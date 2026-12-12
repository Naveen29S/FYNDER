import { useMemo } from "react";
import {
  CheckCircle2,
  Coins,
  Lock,
  MessageSquare,
  PlusCircle,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Unlock
} from "lucide-react";

export default function ClaimEscrowFlow({
  claims = [],
  lostPosts = [],
  foundPosts = [],
  onOpenVerifyModal,
  onOpenHandoverModal
}) {
  const lostMap = useMemo(() => Object.fromEntries(lostPosts.map((p) => [p.id, p])), [lostPosts]);
  const foundMap = useMemo(() => Object.fromEntries(foundPosts.map((p) => [p.id, p])), [foundPosts]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-bold text-white">2-Tier AI Verification &amp; Dual-QR Escrow</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Tier A instant cryptographic proofs or Tier B 5-Signal Forensic scorecards unlock gated WS Masked
            Chat, leading to Dual-QR 85%/15% settlement or 14-day automatic owner refund.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenVerifyModal({})}
          className="flex items-center gap-1.5 self-start rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 hover:bg-cyan-400 sm:self-auto"
        >
          <PlusCircle className="h-4 w-4" />
          New 2-Tier Verification
        </button>
      </div>

      {/* Escrow Active Overview */}
      <div className="grid gap-3 sm:grid-cols-3">
        {lostPosts
          .filter((lp) => lp.reward_inr > 0)
          .slice(0, 6)
          .map((lp) => (
            <div key={lp.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-semibold text-white">{lp.title}</span>
                <span className="shrink-0 font-mono font-bold text-emerald-300">₹{lp.reward_inr}</span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                <span>{lp.escrow_mode === "web3" ? "Polygon Amoy" : "UPI-Escrow"}</span>
                <span className="uppercase text-cyan-300">{lp.escrow_status || lp.status}</span>
              </div>
              {lp.escrow_status === "locked" && (
                <button
                  type="button"
                  onClick={() => onOpenHandoverModal({ lostPost: lp })}
                  className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 py-1.5 text-[11px] font-medium text-amber-200 hover:bg-amber-500/20"
                >
                  <Coins className="h-3.5 w-3.5" />
                  Inspect 14-Day Escrow / Simulate Expiry
                </button>
              )}
            </div>
          ))}
      </div>

      {/* Claims List */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Verification Claims ({claims.length})
        </h3>

        {claims.map((claim) => {
          const lp = lostMap[claim.lost_post_id];
          const fp = foundMap[claim.found_post_id];
          return (
            <article
              key={claim.id}
              className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/80 p-4 md:flex-row md:items-center"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs text-slate-400">{claim.id}</span>
                  <span className="rounded bg-cyan-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-cyan-300">
                    {claim.verification_tier === "tier_a" ? "Tier A Proof" : "Tier B Forensic"}
                  </span>
                  <span
                    className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      claim.chat_unlocked
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-rose-500/15 text-rose-300"
                    }`}
                  >
                    {claim.chat_unlocked ? (
                      <>
                        <Unlock className="h-3 w-3" /> Verified ({claim.total_score}/100)
                      </>
                    ) : (
                      <>
                        <Lock className="h-3 w-3" /> Rejected ({claim.total_score}/100)
                      </>
                    )}
                  </span>
                  <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] text-slate-300">
                    Status: {claim.status}
                  </span>
                </div>

                <div className="text-sm font-semibold text-white">
                  {lp?.title || claim.lost_post_id}{" "}
                  <span className="font-normal text-slate-400">
                    &harr; {fp?.found_location || claim.found_post_id}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                  {claim.tier_a_result && (
                    <span className="flex items-center gap-1">
                      {claim.tier_a_result.ceir_status === "stolen_ceir" ? (
                        <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5 text-cyan-400" />
                      )}
                      {claim.tier_a_result.method || "tier_a"} ({claim.tier_a_result.ceir_status})
                    </span>
                  )}
                  {claim.tier_b_breakdown && (
                    <span className="flex items-center gap-1">
                      <CheckCircle2
                        className={`h-3.5 w-3.5 ${
                          claim.tier_b_breakdown.temporal_gate_passed ? "text-emerald-400" : "text-rose-400"
                        }`}
                      />
                      Temporal: {claim.tier_b_breakdown.temporal_gate_passed ? "PASS" : "FAIL"} &bull;
                      Interior: {claim.tier_b_breakdown.interior_score}/35 &bull; Twin:{" "}
                      {claim.tier_b_breakdown.visual_twin_score}/25
                    </span>
                  )}
                  <span>Deep Worker: {claim.deep_forensic_status}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenVerifyModal({ claim })}
                  className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Scorecard &amp; Chat
                </button>

                {claim.chat_unlocked && (
                  <button
                    type="button"
                    onClick={() => onOpenHandoverModal({ claim, lostPost: lp })}
                    className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    Dual-QR Handover
                  </button>
                )}
              </div>
            </article>
          );
        })}

        {claims.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-500">
            No claims yet. Click &ldquo;New 2-Tier Verification&rdquo; or pick an item from the Radar tab to test
            Lockscreen OTP, IMEI/DigiLocker, or 5-Signal Tier B scoring.
          </div>
        )}
      </div>
    </div>
  );
}
