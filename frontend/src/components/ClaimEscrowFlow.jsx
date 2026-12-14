import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coins,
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
    return "Released (85% Finder / 15% Fee)";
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

  const escrowPosts = useMemo(
    () => lostPosts.filter((lp) => Number(lp.reward_inr) > 0).slice(0, 6),
    [lostPosts]
  );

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
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            Confirm ownership with a quick match or photo and detail check, chat privately without sharing
            phone numbers, and complete a protected Safe Pickup.
          </p>
        </div>
        <GoldButton
          type="button"
          variant="primary"
          size="md"
          onClick={() => onOpenVerifyModal({})}
          leftIcon={<PlusCircle className="h-4 w-4" />}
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
              return (
                <GlassCard key={lp.id} variant="default" padding="md" className="space-y-3 rounded-2xl p-5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-display text-sm font-bold text-[var(--text-primary)]">
                      {lp.title}
                    </span>
                    <span className="shrink-0 font-bold text-[var(--accent-emerald)] tabular-nums">
                      ₹{split.total.toLocaleString("en-IN")}
                    </span>
                  </div>

                  {/* 85% / 15% Ledger Breakdown */}
                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2.5 text-[11px]">
                    <div>
                      <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                        85% Finder Share
                      </div>
                      <div className="font-semibold text-[var(--accent-emerald)] tabular-nums">
                        ₹{split.finder.toLocaleString("en-IN")}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                        15% Platform Fee
                      </div>
                      <div className="font-semibold text-[var(--accent-gold)] tabular-nums">
                        ₹{split.platform.toLocaleString("en-IN")}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
                      {timerText}
                    </span>
                    <StatusPill tone={lp.escrow_status === "locked" ? "gold" : "emerald"} size="xs">
                      {lp.escrow_mode === "web3" ? "Polygon" : "Protected"} &bull; {lp.escrow_status || lp.status}
                    </StatusPill>
                  </div>

                  {lp.escrow_status === "locked" && (
                    <GoldButton
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => onOpenHandoverModal({ lostPost: lp })}
                      leftIcon={<Coins className="h-3.5 w-3.5" />}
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

          return (
            <GlassCard as="article" key={claim.id} variant="default" padding="md" className="space-y-3.5 rounded-2xl p-5">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-[var(--text-muted)]">{claim.id}</span>
                    <StatusPill tone="info" size="xs">
                      {claim.verification_tier === "tier_a" ? "Quick Match" : "Photo & Detail Check"}
                    </StatusPill>
                    <StatusPill
                      tone={claim.chat_unlocked ? "emerald" : "danger"}
                      size="xs"
                      icon={claim.chat_unlocked ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                    >
                      {claim.chat_unlocked ? "Verified" : "Needs Review"} ({claim.total_score}/100)
                    </StatusPill>
                    <StatusPill tone="neutral" size="xs">
                      {claim.status}
                    </StatusPill>
                    {filedDispute && (
                      <StatusPill tone="gold" size="xs" icon={<AlertTriangle className="h-3 w-3" />}>
                        Dispute {filedDispute.status || "open"}
                      </StatusPill>
                    )}
                  </div>

                  <div className="font-display text-base font-bold text-[var(--text-primary)]">
                    {lp?.title || claim.lost_post_id}{" "}
                    <span className="font-sans text-sm font-normal text-[var(--text-secondary)]">
                      &harr; {fp?.found_location || claim.found_post_id}
                    </span>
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

                  {/* Protected Reward 85% / 15% + 14-day Timer Strip */}
                  {split && (
                    <div className="inline-flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3.5 py-2 text-xs">
                      <span className="font-semibold text-[var(--text-primary)]">
                        Protected Reward ₹{split.total.toLocaleString("en-IN")}:
                      </span>
                      <span className="font-medium text-[var(--accent-emerald)] tabular-nums">
                        85% Finder ₹{split.finder.toLocaleString("en-IN")}
                      </span>
                      <span className="font-medium text-[var(--accent-gold)] tabular-nums">
                        15% Fee ₹{split.platform.toLocaleString("en-IN")}
                      </span>
                      <span className="flex items-center gap-1 text-[var(--text-muted)]">
                        <Clock className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
                        {formatRefundTimer(lp)}
                      </span>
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
                    leftIcon={<MessageSquare className="h-3.5 w-3.5" />}
                  >
                    Details &amp; Chat
                  </GoldButton>

                  {claim.chat_unlocked && (
                    <GoldButton
                      type="button"
                      variant="emerald"
                      size="sm"
                      onClick={() => onOpenHandoverModal({ claim, lostPost: lp })}
                      leftIcon={<QrCode className="h-3.5 w-3.5" />}
                    >
                      Safe Pickup
                    </GoldButton>
                  )}

                  {claim.found_post_id && (
                    <a
                      href={getCustodyReceiptUrl(claim.found_post_id)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] px-3 text-xs font-semibold text-[var(--accent-emerald)] transition hover:brightness-95"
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
                    leftIcon={<AlertTriangle className="h-3.5 w-3.5" />}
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
                      Report an issue for claim <span className="font-mono">{claim.id}</span>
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
