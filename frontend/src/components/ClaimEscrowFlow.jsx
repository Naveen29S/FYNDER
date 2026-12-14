import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  FileDown,
  Lock,
  MessageSquare,
  PlusCircle,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Unlock
} from "lucide-react";
import { createDispute, getCustodyReceiptUrl } from "../services/api";
import { GlassCard, GoldButton, StatusPill, useToast } from "./ui/index.js";

function computeSplit(amountInr) {
  const total = Math.max(0, Number(amountInr) || 0);
  const finder = Math.round(total * 0.85 * 100) / 100;
  const platform = Math.round((total - finder) * 100) / 100;
  return { total, finder, platform };
}

function formatRefundTimer(lp) {
  if (!lp) return "14-Day Protection Window";
  if (lp.escrow_status === "released" || lp.status === "recovered") {
    return "Paid Out (85% Finder / 15% Fee)";
  }
  if (lp.escrow_status === "refunded" || lp.status === "refunded") {
    return "100% Refunded to Owner";
  }
  const expiryIso = lp.escrow_expires_at;
  const expiryMs = expiryIso
    ? new Date(expiryIso).getTime()
    : lp.created_at
      ? new Date(lp.created_at).getTime() + 14 * 24 * 3600 * 1000
      : NaN;
  if (Number.isNaN(expiryMs)) return "14-Day Refund Protection";

  const remainingSec = Math.max(0, Math.floor((expiryMs - Date.now()) / 1000));
  if (remainingSec === 0) return "Auto-Refund Ready (0h left)";
  const days = Math.floor(remainingSec / 86400);
  const hours = Math.floor((remainingSec % 86400) / 3600);
  return `${days}d ${hours}h until auto-refund`;
}

function EscrowStepTracker({ status = "locked", refunded = false }) {
  const stepIndex = refunded ? 0 : status === "released" || status === "handed_over" ? 3 : 1;
  const steps = [
    { id: 1, label: "1. Reward Held" },
    { id: 2, label: "2. Item Returned" },
    { id: 3, label: "3. Paid Out" }
  ];

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-medium text-[var(--text-secondary)]">
          {refunded ? "Auto-Refunded • Closed" : "Protected Escrow • Ready"}
        </span>
        <span className="text-[var(--text-muted)]">85% Finder / 15% Fee</span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {steps.map((s) => {
          const done = stepIndex >= s.id;
          return (
            <div
              key={s.id}
              className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold transition ${
                done
                  ? "bg-[var(--accent-emerald-soft)] text-[var(--accent-mint)]"
                  : "bg-[var(--bg-surface-2)] text-[var(--text-muted)]"
              }`}
            >
              {done && <Check className="h-3 w-3 shrink-0" />}
              <span className="truncate">{s.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function ClaimEscrowFlow({
  claims = [],
  lostPosts = [],
  foundPosts = [],
  onOpenVerifyModal,
  onOpenHandoverModal
}) {
  const toast = useToast();
  const lostMap = useMemo(() => Object.fromEntries(lostPosts.map((p) => [p.id, p])), [lostPosts]);
  const foundMap = useMemo(() => Object.fromEntries(foundPosts.map((p) => [p.id, p])), [foundPosts]);

  const [disputeClaimId, setDisputeClaimId] = useState("");
  const [disputeReason, setDisputeReason] = useState("");
  const [submittingDispute, setSubmittingDispute] = useState(false);
  const [openedDisputes, setOpenedDisputes] = useState({});
  const [copiedId, setCopiedId] = useState("");

  const escrowPosts = useMemo(
    () => lostPosts.filter((lp) => Number(lp.reward_inr) > 0).slice(0, 6),
    [lostPosts]
  );

  const handleCopyClaimId = (id) => {
    if (!id || typeof navigator === "undefined" || !navigator.clipboard) return;
    navigator.clipboard.writeText(id).then(() => {
      setCopiedId(id);
      toast.info("Claim ID Copied", id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? "" : prev)), 1500);
    });
  };

  const handleOpenDisputeForm = (claimId) => {
    if (disputeClaimId === claimId) {
      setDisputeClaimId("");
      setDisputeReason("");
      return;
    }
    setDisputeClaimId(claimId);
    setDisputeReason("");
  };

  const handleSubmitDispute = async (e, claimId) => {
    e.preventDefault();
    const cleanReason = disputeReason.trim();
    if (cleanReason.length < 5) {
      toast.warning("Reason too short", "Please describe the issue in at least 5 characters.");
      return;
    }
    setSubmittingDispute(true);
    try {
      const created = await createDispute({ claim_id: claimId, reason: cleanReason });
      setOpenedDisputes((prev) => ({ ...prev, [claimId]: created }));
      setDisputeClaimId("");
      setDisputeReason("");
      toast.success(
        "Dispute opened",
        `Review request ${created?.id || ""} sent to Safe-Drop & support moderators.`
      );
    } catch (err) {
      toast.error("Failed to open dispute", err?.detail || err?.message || "Please try again.");
    } finally {
      setSubmittingDispute(false);
    }
  };

  return (
    <div className="space-y-6">
      <GlassCard
        variant="elevated"
        padding="md"
        className="flex flex-col justify-between gap-4 rounded-2xl p-5 sm:flex-row sm:items-center"
      >
        <div>
          <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
            Verification &amp; Pickup
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Verify ownership, chat privately, and complete a Safe Pickup.
          </p>
        </div>
        <GoldButton
          type="button"
          variant="primary"
          size="md"
          onClick={() => onOpenVerifyModal({})}
          leftIcon={PlusCircle}
          className="self-start sm:self-auto"
        >
          Start Verification
        </GoldButton>
      </GlassCard>

      {/* Protected Reward Ledger Overview */}
      {escrowPosts.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
              Protected Reward Ledger ({escrowPosts.length})
            </h3>
            <span className="text-xs text-[var(--text-muted)]">85% Finder &bull; 15% Platform Support</span>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {escrowPosts.map((lp) => {
              const split = computeSplit(lp.reward_inr);
              const timerText = formatRefundTimer(lp);
              const isRefunded = lp.escrow_status === "refunded" || lp.status === "refunded";
              const isReleased = lp.escrow_status === "released" || lp.status === "recovered";

              return (
                <GlassCard key={lp.id} variant="default" padding="md" className="space-y-3 rounded-2xl p-5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-display text-sm font-bold text-[var(--text-primary)]">
                      {lp.title}
                    </span>
                    <StatusPill tone={isReleased ? "emerald" : isRefunded ? "neutral" : "gold"} size="xs">
                      ₹{split.total.toLocaleString("en-IN")}
                    </StatusPill>
                  </div>

                  {/* 3-Step Visual Escrow Tracker */}
                  <EscrowStepTracker
                    status={isReleased ? "released" : "locked"}
                    refunded={isRefunded}
                  />

                  <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
                      {timerText}
                    </span>
                    <span className="font-medium text-[var(--text-muted)]">
                      {lp.escrow_mode === "web3" ? "Polygon Amoy" : "Protected Escrow"}
                    </span>
                  </div>

                  {lp.escrow_status === "locked" && (
                    <GoldButton
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => onOpenHandoverModal({ lostPost: lp })}
                      leftIcon={Coins}
                    >
                      Manage 14-Day Reward
                    </GoldButton>
                  )}
                </GlassCard>
              );
            })}
          </div>
        </section>
      )}

      {/* Claims List */}
      <div className="space-y-3">
        <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
          Active Claims ({claims.length})
        </h3>

        {claims.map((claim) => {
          const lp = lostMap[claim.lost_post_id];
          const fp = foundMap[claim.found_post_id];
          const split = lp && Number(lp.reward_inr) > 0 ? computeSplit(lp.reward_inr) : null;
          const isDisputeOpen = disputeClaimId === claim.id;
          const filedDispute = openedDisputes[claim.id];
          const shortRef = `#${String(claim.id || "").slice(-6)}`;
          const isHandedOver = claim.status === "handed_over" || lp?.escrow_status === "released";
          const isRefunded = lp?.escrow_status === "refunded" || lp?.status === "refunded";

          return (
            <GlassCard as="article" key={claim.id} variant="default" padding="md" className="space-y-3.5 rounded-2xl p-5">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="font-display text-base font-bold text-[var(--text-primary)]">
                      {lp?.title || "Claim Match"}
                    </h4>
                    <span className="text-xs text-[var(--text-secondary)]">
                      &harr; {fp?.found_location || "Found Item"}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyClaimId(claim.id)}
                      title={`Copy full claim ID: ${claim.id}`}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-surface-2)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
                    >
                      <span>{copiedId === claim.id ? "Copied" : shortRef}</span>
                      <Copy className="h-2.5 w-2.5" />
                    </button>
                  </div>

                  {/* Max 2 Status Pills per card */}
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill
                      tone={claim.chat_unlocked ? "emerald" : "danger"}
                      size="xs"
                      icon={claim.chat_unlocked ? Unlock : Lock}
                    >
                      {claim.status === "handed_over"
                        ? "Retrieved • Paid"
                        : claim.chat_unlocked
                          ? "Verified • Payment Pending"
                          : "Needs Review"}
                    </StatusPill>
                    {filedDispute ? (
                      <StatusPill tone="gold" size="xs" icon={AlertTriangle}>
                        Dispute {filedDispute.status || "open"}
                      </StatusPill>
                    ) : (
                      <StatusPill tone="info" size="xs">
                        {claim.verification_tier === "tier_a" ? "Quick Match" : "Photo & Detail Check"}
                      </StatusPill>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
                    {claim.tier_a_result && (
                      <span className="flex items-center gap-1">
                        {claim.tier_a_result.ceir_status === "stolen_ceir" ? (
                          <ShieldAlert className="h-3.5 w-3.5 text-rose-500" />
                        ) : (
                          <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
                        )}
                        {claim.tier_a_result.ceir_status === "stolen_ceir"
                          ? "Device Flagged"
                          : "Device Check Clear"}
                      </span>
                    )}
                    {claim.tier_b_breakdown && (
                      <span className="flex items-center gap-1">
                        <CheckCircle2
                          className={`h-3.5 w-3.5 ${
                            claim.tier_b_breakdown.temporal_gate_passed
                              ? "text-[var(--accent-emerald)]"
                              : "text-rose-500"
                          }`}
                        />
                        Time check: {claim.tier_b_breakdown.temporal_gate_passed ? "Passed" : "Failed"} &bull;
                        Details: {claim.tier_b_breakdown.interior_score}/35 &bull; Photo match:{" "}
                        {claim.tier_b_breakdown.visual_twin_score}/25
                      </span>
                    )}
                    <span>Background check: {claim.deep_forensic_status}</span>
                  </div>

                  {/* 3-Step Visual Escrow Tracker & Reward Breakdown */}
                  {split && (
                    <div className="space-y-2 rounded-xl bg-[var(--bg-surface-2)]/75 p-3 text-xs">
                      <EscrowStepTracker
                        status={isHandedOver ? "released" : "locked"}
                        refunded={isRefunded}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                          Reward ₹{split.total.toLocaleString("en-IN")} (
                          <span className="text-[var(--accent-emerald)]">
                            ₹{split.finder.toLocaleString("en-IN")} Finder
                          </span>{" "}
                          &middot;{" "}
                          <span className="text-[var(--accent-gold)]">
                            ₹{split.platform.toLocaleString("en-IN")} Fee
                          </span>
                          )
                        </span>
                        <span className="flex items-center gap-1 text-[var(--text-muted)]">
                          <Clock className="h-3 w-3 text-[var(--accent-gold)]" />
                          {formatRefundTimer(lp)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  <GoldButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onOpenVerifyModal({ claim })}
                    leftIcon={MessageSquare}
                  >
                    Details &amp; Chat
                  </GoldButton>

                  {claim.chat_unlocked && (
                    <GoldButton
                      type="button"
                      variant="emerald"
                      size="sm"
                      onClick={() => onOpenHandoverModal({ claim, lostPost: lp })}
                      leftIcon={QrCode}
                    >
                      Safe Pickup
                    </GoldButton>
                  )}

                  {claim.found_post_id && (
                    <a
                      href={getCustodyReceiptUrl(claim.found_post_id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] px-3 text-xs font-semibold text-[var(--accent-mint)] transition hover:brightness-95"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      Download Custody Receipt PDF
                    </a>
                  )}

                  <GoldButton
                    type="button"
                    variant="danger"
                    size="sm"
                    onClick={() => handleOpenDisputeForm(claim.id)}
                    leftIcon={AlertTriangle}
                  >
                    {isDisputeOpen ? "Cancel Dispute" : "Open Dispute"}
                  </GoldButton>
                </div>
              </div>

              {/* Quick Inline Dispute Form */}
              {isDisputeOpen && (
                <form
                  onSubmit={(e) => handleSubmitDispute(e, claim.id)}
                  className="space-y-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Report an issue for {lp?.title || "claim"} (<span className="font-mono">{shortRef}</span>)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        "Item mismatch at Safe-Drop desk",
                        "Duplicate ownership claim needs moderator review"
                      ].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setDisputeReason(preset)}
                          className="rounded-full border border-rose-500/35 bg-[var(--bg-surface-1)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      required
                      minLength={5}
                      maxLength={2000}
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      placeholder="Describe what happened (min 5 characters)..."
                      className="flex-1 rounded-lg border border-rose-500/35 bg-[var(--bg-surface-1)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-rose-500 focus:outline-none"
                    />
                    <GoldButton
                      type="submit"
                      variant="danger"
                      size="sm"
                      loading={submittingDispute}
                    >
                      Submit Dispute
                    </GoldButton>
                  </div>
                </form>
              )}
            </GlassCard>
          );
        })}

        {claims.length === 0 && (
          <GlassCard variant="subtle" padding="lg" className="rounded-2xl p-6 text-center text-xs text-[var(--text-muted)]">
            No active claims yet. Click &ldquo;Start Verification&rdquo; or choose an item from Lost &amp; Found to
            verify ownership.
          </GlassCard>
        )}
      </div>
    </div>
  );
}
