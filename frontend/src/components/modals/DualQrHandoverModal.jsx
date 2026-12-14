import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  ExternalLink,
  QrCode,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  Wallet
} from "lucide-react";
import ModalShell from "./ModalShell";
import { StatusPill, useToast } from "../ui/index.js";
import { createProxyQr, executeHandover, getEscrowStatus, triggerAutoRefund } from "../../services/api";
import {
  connectPolygonWallet,
  getWalletState,
  hasBrowserWallet,
  releaseBountyOnChain
} from "../../services/web3Wallet";
import { BackendQrSvg, DeterministicQrSvg } from "../../utils/qrMatrix";

function formatCountdown(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(rem)}s`;
}

export default function DualQrHandoverModal({
  open,
  onClose,
  claim = null,
  lostPost = null,
  onSettled
}) {
  const toast = useToast();
  const targetItemId = claim?.lost_post_id || lostPost?.id || "";
  const [escrow, setEscrow] = useState(null);
  const [escrowMissing, setEscrowMissing] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const [ownerQrToken, setOwnerQrToken] = useState("");
  const [finderConfirmed, setFinderConfirmed] = useState(true);
  const [finderWallet, setFinderWallet] = useState("");
  const [copiedToken, setCopiedToken] = useState(false);

  const [handoverReceipt, setHandoverReceipt] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Polygon Amoy Web3 Wallet state
  const [walletState, setWalletState] = useState(null);
  const [walletConnecting, setWalletConnecting] = useState(false);
  const [onChainBusy, setOnChainBusy] = useState(false);
  const [onChainResult, setOnChainResult] = useState(null);

  // Trusted Delegate Pickup (Inter-City) tab state
  const [activeTab, setActiveTab] = useState("direct"); // "direct" | "proxy"
  const [delegateName, setDelegateName] = useState("");
  const [delegateLast4, setDelegateLast4] = useState("");
  const [proxyQr, setProxyQr] = useState(null);
  const [proxyLoading, setProxyLoading] = useState(false);
  const [copiedProxyToken, setCopiedProxyToken] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setHandoverReceipt(null);
    setOwnerQrToken(claim?.handover_token || "");
    setFinderConfirmed(true);
    setEscrow(null);
    setEscrowMissing(false);
    setActiveTab("direct");
    setProxyQr(null);
    setDelegateName("");
    setDelegateLast4("");
    setOnChainResult(null);

    getWalletState()
      .then((ws) => setWalletState(ws))
      .catch(() => {});

    if (!targetItemId) return;
    getEscrowStatus(targetItemId)
      .then((res) => {
        setEscrow(res);
        setSecondsLeft(res.seconds_remaining || 0);
      })
      .catch((err) => {
        if (err?.status === 404) {
          setEscrowMissing(true);
        } else {
          setError(err?.detail || err?.message || "Could not load protected reward state.");
        }
      });
  }, [open, targetItemId, claim?.handover_token]);

  useEffect(() => {
    if (!open || !escrow || escrow.status !== "locked") return undefined;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [open, escrow]);

  const handleCopyToken = () => {
    if (!claim?.handover_token || !navigator.clipboard) return;
    navigator.clipboard.writeText(claim.handover_token).then(() => {
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1500);
    });
  };

  const handleHandover = async (e) => {
    e.preventDefault();
    if (!claim?.id) {
      setError("Ownership verification must pass before a Pickup QR handover can finish.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const res = await executeHandover(claim.id, {
        owner_qr_token: ownerQrToken.trim(),
        finder_qr_confirmed: finderConfirmed,
        finder_wallet: finderWallet.trim() || null
      });
      setHandoverReceipt(res);
      if (targetItemId && !escrowMissing) {
        getEscrowStatus(targetItemId)
          .then((fresh) => {
            setEscrow(fresh);
            setSecondsLeft(fresh.seconds_remaining || 0);
          })
          .catch(() => {});
      }
      if (onSettled) onSettled({ type: "handover", receipt: res });
    } catch (err) {
      setError(err?.detail || err?.message || "Pickup handover failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleSimulateExpiry = async () => {
    const idForRefund = escrow?.lost_post_id || targetItemId;
    if (!idForRefund) return;
    setError("");
    setLoading(true);
    try {
      const updated = await triggerAutoRefund(idForRefund, { simulateExpiry: true });
      setEscrow(updated);
      setSecondsLeft(0);
      if (onSettled) onSettled({ type: "auto_refund", escrow: updated });
    } catch (err) {
      setError(err?.detail || err?.message || "Auto-refund trigger failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyProxyToken = () => {
    if (!proxyQr?.proxy_qr_token || !navigator.clipboard) return;
    navigator.clipboard.writeText(proxyQr.proxy_qr_token).then(() => {
      setCopiedProxyToken(true);
      setTimeout(() => setCopiedProxyToken(false), 1500);
    });
  };

  const handleGenerateProxyQr = async (e) => {
    e.preventDefault();
    if (!claim?.id) {
      setError("A verified claim is required before issuing a Delegate Pickup QR.");
      return;
    }
    const cleanName = delegateName.trim();
    const cleanLast4 = delegateLast4.trim();
    if (cleanName.length < 2) {
      setError("Delegate name must be at least 2 characters.");
      return;
    }
    if (!/^\d{4}$/.test(cleanLast4)) {
      setError("Delegate ID last 4 digits must be exactly 4 digits.");
      return;
    }
    setError("");
    setProxyLoading(true);
    try {
      const res = await createProxyQr(claim.id, {
        delegate_name: cleanName,
        delegate_last4: cleanLast4,
        expires_in_hours: 24
      });
      setProxyQr(res);
    } catch (err) {
      setError(err?.detail || err?.message || "Failed to generate Delegate Pickup QR.");
    } finally {
      setProxyLoading(false);
    }
  };

  const handleConnectPolygonWallet = async () => {
    setError("");
    setWalletConnecting(true);
    try {
      const res = await connectPolygonWallet();
      const fresh = await getWalletState();
      setWalletState({ ...fresh, ...res });
      if (res.connected) {
        toast.success(
          "Polygon Wallet Connected",
          `${res.address?.slice(0, 6)}...${res.address?.slice(-4)} on Chain ${res.chainId}`
        );
      } else {
        toast.info(
          "Sandbox Escrow Mode",
          "No MetaMask extension detected — using sandbox escrow fallback."
        );
      }
    } catch (err) {
      const msg = err?.message || "Wallet connection cancelled.";
      setError(msg);
      toast.error("Wallet Error", msg);
    } finally {
      setWalletConnecting(false);
    }
  };

  const handleReleaseOnChain = async () => {
    setError("");
    setOnChainBusy(true);
    try {
      const res = await releaseBountyOnChain({
        itemId: targetItemId,
        finderAddress: finderWallet.trim() || walletState?.address || "",
        handoverCode: ownerQrToken.trim() || claim?.handover_token || ""
      });
      setOnChainResult(res);
      if (res.mode === "polygon_amoy" && res.txHash) {
        toast.success("On-Chain Release Confirmed", `Polygon Amoy tx ${res.txHash.slice(0, 10)}...`);
      } else {
        toast.info(
          "Sandbox Fallback Executed",
          "Prepared zero-PII handover hash without an active MetaMask contract."
        );
      }
    } catch (err) {
      const msg = err?.shortMessage || err?.message || "On-chain releaseBounty failed.";
      setError(msg);
      toast.error("On-Chain Release Failed", msg);
    } finally {
      setOnChainBusy(false);
    }
  };

  const qrValue = claim?.handover_token || `NO-TOKEN-${targetItemId || "NONE"}`;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Pickup Verification & Reward Release"
      subtitle="85% Finder / 15% Platform reward split with 14-day automatic refund protection."
      badge={
        escrow ? (
          <StatusPill
            tone={
              escrow.status === "released"
                ? "emerald"
                : escrow.status === "refunded"
                  ? "gold"
                  : "info"
            }
            size="xs"
          >
            Reward: {escrow.status}
          </StatusPill>
        ) : null
      }
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        {/* 14-Day Protected Reward Countdown & Split Card */}
        {escrow ? (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <Clock className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
                  14-Day Auto-Refund Window
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-[var(--text-primary)] tabular-nums">
                  {escrow.status === "locked"
                    ? formatCountdown(secondsLeft)
                    : escrow.status === "refunded"
                      ? "EXPIRED -> 100% REFUNDED"
                      : "RELEASED ON PICKUP"}
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  Mode: <span className="font-medium text-[var(--accent-primary)]">{escrow.mode}</span> (
                  {escrow.execution_mode}) &bull; Expires: {new Date(escrow.expires_at).toLocaleString()}
                </div>
              </div>

              {escrow.status === "locked" && (
                <button
                  type="button"
                  onClick={handleSimulateExpiry}
                  disabled={loading}
                  className="flex items-center gap-1.5 rounded-xl border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent-gold)] transition hover:brightness-95 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Test 14-Day Auto-Refund
                </button>
              )}
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-2.5">
                <div className="text-[11px] text-[var(--text-muted)]">Protected Reward</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[var(--text-primary)] tabular-nums">
                  ₹{Number(escrow.amount_inr).toLocaleString("en-IN")}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] p-2.5">
                <div className="text-[11px] text-[var(--accent-mint)]">Finder Share (85%)</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[var(--accent-mint)] tabular-nums">
                  ₹{Number(escrow.finder_share_inr).toLocaleString("en-IN")}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--accent-primary-soft)] p-2.5">
                <div className="text-[11px] text-[var(--accent-primary)]">Platform Fee (15%)</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[var(--accent-primary)] tabular-nums">
                  ₹{Number(escrow.platform_fee_inr).toLocaleString("en-IN")}
                </div>
              </div>
            </div>

            {(escrow.tx_hash || escrow.handover_hash) && (
              <div className="mt-3 space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                {escrow.tx_hash && (
                  <div className="truncate">
                    <span className="text-[var(--text-muted)]">tx_hash:</span> {escrow.tx_hash}
                  </div>
                )}
                {escrow.handover_hash && (
                  <div className="truncate">
                    <span className="text-[var(--text-muted)]">pickup_proof:</span> {escrow.handover_hash}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : escrowMissing ? (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3.5 text-xs text-[var(--text-secondary)]">
            No reward attached (₹0 voluntary reward). Pickup QR still confirms safe handover and closes the case.
          </div>
        ) : (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-4 text-xs text-[var(--text-secondary)]">
            <div className="font-semibold text-[var(--text-primary)]">Pickup QR Ready After Ownership Match</div>
            <p className="mt-1">
              Complete Quick Match or Detail Check in &ldquo;Claims&rdquo; first to issue a Pickup QR code. While
              unclaimed, you can view the 14-day timer or test{" "}
              <strong className="text-[var(--accent-gold)]">14-Day Auto-Refund</strong> above.
            </p>
          </div>
        )}

        {/* Handover Mode Tabs */}
        {claim && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("direct")}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "direct"
                  ? "border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] text-[var(--accent-mint)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <QrCode className="h-3.5 w-3.5" />
              In-Person Pickup QR
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("proxy")}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "proxy"
                  ? "border-[var(--border-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <UserCheck className="h-3.5 w-3.5" />
              Trusted Delegate Pickup
            </button>
          </div>
        )}

        {/* Trusted Delegate Pickup Section */}
        {claim && activeTab === "proxy" ? (
          <div className="space-y-4 rounded-2xl border border-[var(--border-gold)] bg-[var(--bg-surface-2)]/70 p-4">
            <div className="flex items-start gap-2.5 text-xs">
              <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-gold)]" />
              <div>
                <div className="font-semibold text-[var(--text-primary)]">Trusted Delegate Pickup (24h)</div>
                <p className="mt-0.5 text-[var(--text-secondary)]">
                  Issue a single-use, 24-hour pickup QR for a trusted friend or courier verified by their ID last 4
                  digits.
                </p>
              </div>
            </div>

            <form onSubmit={handleGenerateProxyQr} className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">Delegate Full Name *</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={delegateName}
                  onChange={(e) => setDelegateName(e.target.value)}
                  placeholder="e.g. Rohan Nair"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-gold)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">Delegate ID Last-4 Digits *</span>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  value={delegateLast4}
                  onChange={(e) => setDelegateLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="4821"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-gold)] focus:outline-none"
                />
              </label>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={proxyLoading || !claim.chat_unlocked}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-gold)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--accent-gold-hover)] disabled:opacity-45"
                >
                  <UserCheck className="h-4 w-4" />
                  {proxyLoading ? "Generating Pickup QR..." : "Generate 24h Delegate Pickup QR"}
                </button>
              </div>
            </form>

            {proxyQr && (
              <div className="grid gap-4 rounded-xl border border-[var(--border-emerald)] bg-[var(--bg-surface-1)] p-3.5 sm:grid-cols-[auto_1fr]">
                <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-2.5">
                  <BackendQrSvg
                    svgMarkup={proxyQr.qr_svg}
                    fallbackValue={proxyQr.proxy_qr_token}
                    size={132}
                  />
                  <div className="mt-2 flex items-center gap-1.5 font-mono text-[10px] text-[var(--accent-gold)]">
                    <span className="max-w-[120px] truncate">{proxyQr.proxy_qr_token}</span>
                    <button
                      type="button"
                      onClick={handleCopyProxyToken}
                      aria-label="Copy delegate QR code"
                      className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  </div>
                  {copiedProxyToken && <span className="mt-0.5 text-[10px] text-[var(--accent-mint)]">Copied</span>}
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--accent-mint)]">
                    <CheckCircle2 className="h-4 w-4" />
                    Delegate Pickup QR Issued
                  </div>
                  <div className="grid gap-1 text-[var(--text-secondary)]">
                    <div>
                      <span className="text-[var(--text-muted)]">Delegate:</span>{" "}
                      <strong className="text-[var(--text-primary)]">{proxyQr.delegate_name}</strong> (ID ****
                      {proxyQr.delegate_last4})
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)]">Expires:</span>{" "}
                      <span className="font-mono text-[var(--accent-gold)]">
                        {proxyQr.expires_at ? new Date(proxyQr.expires_at).toLocaleString() : "24h"}
                      </span>
                    </div>
                    <div className="truncate font-mono text-[11px]">
                      <span className="text-[var(--text-muted)]">pickup_code:</span>{" "}
                      <span className="text-[var(--accent-primary)]">{proxyQr.proxy_qr_token}</span>
                    </div>
                    <div className="truncate font-mono text-[11px]">
                      <span className="text-[var(--text-muted)]">auth_hash:</span>{" "}
                      <span className="text-[var(--accent-mint)]">{proxyQr.proxy_auth_hash}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : handoverReceipt ? (
          <div className="rounded-2xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] p-4 text-xs text-[var(--text-primary)]">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--accent-mint)]">
              <CheckCircle2 className="h-5 w-5" />
              Pickup Confirmed &amp; Reward Released!
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <div>
                <span className="text-[var(--text-secondary)]">Finder Payout (85%):</span>{" "}
                <strong className="font-mono text-[var(--accent-mint)]">₹{handoverReceipt.finder_share_inr}</strong>
              </div>
              <div>
                <span className="text-[var(--text-secondary)]">Platform Fee (15%):</span>{" "}
                <strong className="font-mono text-[var(--accent-primary)]">₹{handoverReceipt.platform_fee_inr}</strong>
              </div>
              <div>
                <span className="text-[var(--text-secondary)]">Mode:</span>{" "}
                <strong className="font-mono text-[var(--text-primary)]">{handoverReceipt.execution_mode}</strong>
              </div>
            </div>
            <div className="mt-2 space-y-1 font-mono text-[11px] text-[var(--text-secondary)]">
              <div className="truncate">handoverHash: {handoverReceipt.handover_hash}</div>
              <div className="truncate">txHash: {handoverReceipt.tx_hash}</div>
            </div>
          </div>
        ) : claim ? (
          <form
            onSubmit={handleHandover}
            className="grid gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-4 sm:grid-cols-[auto_1fr]"
          >
            <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-3">
              <DeterministicQrSvg value={qrValue} size={136} label="Owner Pickup QR" />
              <div className="mt-2 flex items-center gap-1.5 font-mono text-[11px] text-[var(--accent-primary)]">
                <QrCode className="h-3.5 w-3.5" />
                <span>{claim.handover_token || "LOCKED"}</span>
                {claim.handover_token && (
                  <button
                    type="button"
                    onClick={handleCopyToken}
                    aria-label="Copy pickup code"
                    className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                )}
              </div>
              {copiedToken && <span className="mt-0.5 text-[10px] text-[var(--accent-mint)]">Copied</span>}
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <ShieldCheck className="h-4 w-4 text-[var(--accent-emerald)]" />
                Confirm Safe In-Person Pickup
              </div>

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">Owner Pickup QR Code *</span>
                <input
                  type="text"
                  required
                  value={ownerQrToken}
                  onChange={(e) => setOwnerQrToken(e.target.value)}
                  placeholder="QR-..."
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">
                  Finder Payout Account (Optional — defaults to finder profile)
                </span>
                <input
                  type="text"
                  value={finderWallet}
                  onChange={(e) => setFinderWallet(e.target.value)}
                  placeholder="0x3333... (defaults to finder profile)"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={finderConfirmed}
                  onChange={(e) => setFinderConfirmed(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-subtle)] bg-[var(--bg-surface-1)] text-[var(--accent-emerald)]"
                />
                Both Owner and Finder scanned Pickup QR at meetup
              </label>

              <button
                type="submit"
                disabled={
                  loading ||
                  !claim.chat_unlocked ||
                  claim.status === "handed_over" ||
                  escrow?.status === "released" ||
                  escrow?.status === "refunded"
                }
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-emerald)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-105 disabled:opacity-45"
              >
                <Coins className="h-4 w-4" />
                {loading
                  ? "Releasing Reward..."
                  : claim.status === "handed_over"
                    ? "Pickup Completed"
                    : "Confirm Pickup & Release Reward"}
              </button>

              <button
                type="button"
                onClick={handleReleaseOnChain}
                disabled={onChainBusy || !claim.chat_unlocked}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-4 py-2 text-xs font-semibold text-[var(--accent-gold)] transition hover:brightness-95 disabled:opacity-45"
              >
                <Wallet className="h-4 w-4" />
                {onChainBusy
                  ? "Submitting Polygon Amoy Tx..."
                  : "Release Bounty On-Chain (Polygon Amoy)"}
              </button>
            </div>
          </form>
        ) : (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-4 text-xs text-[var(--text-secondary)]">
            <div className="font-semibold text-[var(--text-primary)]">Pickup QR Ready After Ownership Match</div>
            <p className="mt-1">
              Complete Quick Match or Detail Check in &ldquo;Claims&rdquo; first to issue a Pickup QR code. While
              unclaimed, you can view the 14-day timer or test{" "}
              <strong className="text-[var(--accent-gold)]">14-Day Auto-Refund</strong> above.
            </p>
          </div>
        )}

        {/* Polygon Amoy Web3 Wallet & On-Chain Settlement Status */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-[var(--accent-primary)]" />
              <span className="font-semibold text-[var(--text-primary)]">
                Polygon Amoy Web3 Escrow (Chain 80002)
              </span>
              <StatusPill
                tone={walletState?.mode === "polygon_amoy" ? "emerald" : "neutral"}
                size="xs"
              >
                {walletState?.mode === "polygon_amoy"
                  ? "Polygon Amoy Connected"
                  : hasBrowserWallet()
                    ? "MetaMask Detected"
                    : "Sandbox Fallback"}
              </StatusPill>
            </div>

            <button
              type="button"
              onClick={handleConnectPolygonWallet}
              disabled={walletConnecting}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 text-[11px] font-semibold text-[var(--accent-primary)] transition hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              {walletConnecting
                ? "Connecting..."
                : walletState?.address
                  ? `${walletState.address.slice(0, 6)}...${walletState.address.slice(-4)}`
                  : "Connect MetaMask (Polygon Amoy)"}
            </button>
          </div>

          {onChainResult && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 text-[11px]">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="font-semibold text-[var(--accent-mint)]">
                  {onChainResult.mode === "polygon_amoy"
                    ? "Polygon Amoy releaseBounty Confirmed"
                    : "Sandbox Fallback Settlement Ready"}
                </div>
                <div className="truncate font-mono text-[var(--text-secondary)]">
                  {onChainResult.txHash
                    ? `tx: ${onChainResult.txHash}`
                    : `handoverHash: ${onChainResult.handoverHash}`}
                </div>
              </div>
              {onChainResult.explorerUrl && (
                <a
                  href={onChainResult.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  PolygonScan
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
