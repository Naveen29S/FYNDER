import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  QrCode,
  RotateCcw,
  ShieldCheck
} from "lucide-react";
import ModalShell from "./ModalShell";
import { executeHandover, getEscrowStatus, triggerAutoRefund } from "../../services/api";
import { DeterministicQrSvg } from "../../utils/qrMatrix";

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

  useEffect(() => {
    if (!open) return;
    setError("");
    setHandoverReceipt(null);
    setOwnerQrToken(claim?.handover_token || "");
    setFinderConfirmed(true);
    setEscrow(null);
    setEscrowMissing(false);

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
          setError(err?.detail || err?.message || "Could not load escrow state.");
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
      setError("A verified claim is required before Dual-QR handover can execute.");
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
      setError(err?.detail || err?.message || "Dual-QR handover failed.");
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

  const qrValue = claim?.handover_token || `NO-TOKEN-${targetItemId || "NONE"}`;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Dual-QR Handover & 14-Day Escrow Settlement"
      subtitle="Atomic 85% Finder / 15% FYNDER bounty split + zero-PII handoverHash + 14-day time-locked auto-refund."
      badge={
        escrow ? (
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
              escrow.status === "released"
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : escrow.status === "refunded"
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                  : "border-cyan-500/40 bg-cyan-500/15 text-cyan-300"
            }`}
          >
            Escrow: {escrow.status}
          </span>
        ) : null
      }
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* 14-Day Escrow Countdown & Split Card */}
        {escrow ? (
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  <Clock className="h-3.5 w-3.5 text-amber-400" />
                  14-Day Time-Locked Auto-Refund Window
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
                  {escrow.status === "locked"
                    ? formatCountdown(secondsLeft)
                    : escrow.status === "refunded"
                      ? "EXPIRED -> 100% REFUNDED"
                      : "SETTLED ON HANDOVER"}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Mode: <span className="text-cyan-300">{escrow.mode}</span> ({escrow.execution_mode}) &bull;
                  Expires: {new Date(escrow.expires_at).toLocaleString()}
                </div>
              </div>

              {escrow.status === "locked" && (
                <button
                  type="button"
                  onClick={handleSimulateExpiry}
                  disabled={loading}
                  className="flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Simulate Expiry (14-Day Auto-Refund)
                </button>
              )}
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-lg border border-slate-800 bg-slate-900/90 p-2.5">
                <div className="text-[11px] text-slate-400">Total Locked</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-white tabular-nums">
                  ₹{Number(escrow.amount_inr).toLocaleString("en-IN")}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-2.5">
                <div className="text-[11px] text-emerald-300">Finder Share (85%)</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300 tabular-nums">
                  ₹{Number(escrow.finder_share_inr).toLocaleString("en-IN")}
                </div>
              </div>
              <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/30 p-2.5">
                <div className="text-[11px] text-cyan-300">FYNDER Fee (15%)</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-cyan-300 tabular-nums">
                  ₹{Number(escrow.platform_fee_inr).toLocaleString("en-IN")}
                </div>
              </div>
            </div>

            {(escrow.tx_hash || escrow.handover_hash) && (
              <div className="mt-3 space-y-1 rounded-lg border border-slate-800 bg-slate-900/70 p-2.5 font-mono text-[11px] text-slate-300">
                {escrow.tx_hash && (
                  <div className="truncate">
                    <span className="text-slate-500">tx_hash:</span> {escrow.tx_hash}
                  </div>
                )}
                {escrow.handover_hash && (
                  <div className="truncate">
                    <span className="text-slate-500">handover_hash (zero-PII):</span> {escrow.handover_hash}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : escrowMissing ? (
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs text-slate-300">
            No bounty escrow attached (₹0 voluntary reward). Dual-QR handover still records zero-PII handover
            proof and closes the recovery case.
          </div>
        ) : (
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs text-slate-300">
            <div className="font-semibold text-white">Dual-QR Settlement Awaits Verified Claim</div>
            <p className="mt-1 text-slate-400">
              Complete Tier A or Tier B verification in &ldquo;AI Verify &amp; Escrow&rdquo; first to issue an
              Owner Handover QR token. While unclaimed, you can inspect the 14-day timer or trigger{" "}
              <strong className="text-amber-300">Simulate Expiry</strong> above.
            </p>
          </div>
        )}

        {/* Dual-QR Handover Section */}
        {handoverReceipt ? (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs text-emerald-100">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <CheckCircle2 className="h-5 w-5" />
              Dual-QR Handover Completed &amp; Escrow Released!
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <div>
                <span className="text-slate-400">Finder Payout (85%):</span>{" "}
                <strong className="font-mono text-emerald-300">₹{handoverReceipt.finder_share_inr}</strong>
              </div>
              <div>
                <span className="text-slate-400">Platform Fee (15%):</span>{" "}
                <strong className="font-mono text-cyan-300">₹{handoverReceipt.platform_fee_inr}</strong>
              </div>
              <div>
                <span className="text-slate-400">Mode:</span>{" "}
                <strong className="font-mono text-white">{handoverReceipt.execution_mode}</strong>
              </div>
            </div>
            <div className="mt-2 space-y-1 font-mono text-[11px] text-slate-300">
              <div className="truncate">handoverHash: {handoverReceipt.handover_hash}</div>
              <div className="truncate">txHash: {handoverReceipt.tx_hash}</div>
            </div>
          </div>
        ) : claim ? (
          <form onSubmit={handleHandover} className="grid gap-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4 sm:grid-cols-[auto_1fr]">
            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-slate-900 p-3">
              <DeterministicQrSvg value={qrValue} size={136} label="Owner Handover QR" />
              <div className="mt-2 flex items-center gap-1.5 font-mono text-[11px] text-cyan-300">
                <QrCode className="h-3.5 w-3.5" />
                <span>{claim.handover_token || "LOCKED"}</span>
                {claim.handover_token && (
                  <button
                    type="button"
                    onClick={handleCopyToken}
                    aria-label="Copy handover token"
                    className="rounded p-0.5 text-slate-400 hover:text-white"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                )}
              </div>
              {copiedToken && <span className="mt-0.5 text-[10px] text-emerald-400">Copied</span>}
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <ShieldCheck className="h-4 w-4 text-cyan-400" />
                Confirm Mutual Physical Handover
              </div>

              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Owner Handover QR Token *</span>
                <input
                  type="text"
                  required
                  value={ownerQrToken}
                  onChange={(e) => setOwnerQrToken(e.target.value)}
                  placeholder="QR-..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Finder Payout Wallet (Optional in Sandbox; Polygon Addr in Live Web3)</span>
                <input
                  type="text"
                  value={finderWallet}
                  onChange={(e) => setFinderWallet(e.target.value)}
                  placeholder="0x3333... (defaults to finder profile)"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-200">
                <input
                  type="checkbox"
                  checked={finderConfirmed}
                  onChange={(e) => setFinderConfirmed(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-emerald-500"
                />
                Finder Dual-QR Scan Confirmed at Meetup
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
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-45"
              >
                <Coins className="h-4 w-4" />
                {loading
                  ? "Settling Escrow..."
                  : claim.status === "handed_over"
                    ? "Already Handed Over"
                    : "Release 85% Finder / 15% FYNDER Escrow"}
              </button>
            </div>
          </form>
        ) : (
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs text-slate-300">
            <div className="font-semibold text-white">Dual-QR Settlement Awaits Verified Claim</div>
            <p className="mt-1 text-slate-400">
              Complete Tier A or Tier B verification in &ldquo;AI Verify &amp; Escrow&rdquo; first to issue an
              Owner Handover QR token. While unclaimed, you can inspect the 14-day timer or trigger{" "}
              <strong className="text-amber-300">Simulate Expiry</strong> above.
            </p>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
