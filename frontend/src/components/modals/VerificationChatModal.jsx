import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  KeyRound,
  Lock,
  MessageSquare,
  QrCode,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Unlock,
  Wifi
} from "lucide-react";
import ModalShell from "./ModalShell";
import {
  createLockscreenChallenge,
  getAsyncJob,
  getClaimChat,
  postClaimChat,
  verifyLockscreen,
  verifyMatch
} from "../../services/api";
import { FynderWsClient } from "../../services/ws";

function SignalBar({ label, score, max }) {
  const pct = max > 0 ? Math.min(100, Math.round((score / max) * 100)) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono text-slate-200 tabular-nums">
          {score} / {max}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-800">
        <div
          className={`h-full rounded-full transition-all ${
            pct >= 75 ? "bg-emerald-400" : pct >= 40 ? "bg-cyan-400" : "bg-amber-400"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function VerificationChatModal({
  open,
  onClose,
  auth,
  lostPosts = [],
  foundPosts = [],
  initialClaim = null,
  initialLostId = "",
  initialFoundId = "",
  onClaimUpdated,
  onOpenHandover
}) {
  const [lostPostId, setLostPostId] = useState("");
  const [foundPostId, setFoundPostId] = useState("");
  const [verifyTab, setVerifyTab] = useState("tier_b"); // "lockscreen" | "tier_a" | "tier_b"

  // Lockscreen OTP state
  const [challenge, setChallenge] = useState(null);
  const [submittedOtp, setSubmittedOtp] = useState("");

  // Tier A inputs
  const [serialOrImei, setSerialOrImei] = useState("");
  const [idLast4, setIdLast4] = useState("");
  const [digilockerVerified, setDigilockerVerified] = useState(true);
  const [smartTagId, setSmartTagId] = useState("");

  // Tier B inputs
  const [declaredContents, setDeclaredContents] = useState("");
  const [travelProofText, setTravelProofText] = useState("");
  const [receiptText, setReceiptText] = useState("");
  const [simulateOutage, setSimulateOutage] = useState(false);

  // Claim + Deep forensic + Chat state
  const [claim, setClaim] = useState(null);
  const [deepJobStatus, setDeepJobStatus] = useState("");
  const [deepJobResult, setDeepJobResult] = useState(null);
  const [wsStatus, setWsStatus] = useState("closed");
  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState("");
  const [chatSenderRole, setChatSenderRole] = useState("owner");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const wsRef = useRef(null);
  const chatEndRef = useRef(null);
  const wasOpenRef = useRef(false);
  const lastInitKeyRef = useRef("");

  const selectedLost = useMemo(() => lostPosts.find((p) => p.id === lostPostId), [lostPosts, lostPostId]);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    const initKey = initialClaim
      ? `claim:${initialClaim.id}`
      : `new:${initialLostId || ""}:${initialFoundId || ""}`;
    if (wasOpenRef.current && lastInitKeyRef.current === initKey) {
      return;
    }
    wasOpenRef.current = true;
    lastInitKeyRef.current = initKey;

    setError("");
    if (initialClaim) {
      setClaim(initialClaim);
      setLostPostId(initialClaim.lost_post_id);
      setFoundPostId(initialClaim.found_post_id);
      setDeepJobStatus(initialClaim.deep_forensic_status || "queued");
      setDeepJobResult(null);
      setVerifyTab(
        initialClaim.verification_tier === "tier_a"
          ? initialClaim.tier_a_result?.method === "lockscreen_otp"
            ? "lockscreen"
            : "tier_a"
          : "tier_b"
      );
    } else {
      let defLost = initialLostId || "";
      let defFound = initialFoundId || "";

      if (defLost && !defFound) {
        const targetLost = lostPosts.find((p) => p.id === defLost);
        const matchFound =
          foundPosts.find(
            (fp) => fp.status !== "recovered" && targetLost && fp.category === targetLost.category
          ) || foundPosts[0];
        defFound = matchFound?.id || "";
      } else if (defFound && !defLost) {
        const targetFound = foundPosts.find((p) => p.id === defFound);
        const matchLost =
          lostPosts.find(
            (lp) => lp.status !== "recovered" && lp.status !== "refunded" && targetFound && lp.category === targetFound.category
          ) || lostPosts[0];
        defLost = matchLost?.id || "";
      } else if (!defLost && !defFound) {
        defLost = lostPosts[0]?.id || "";
        const targetLost = lostPosts.find((p) => p.id === defLost);
        const matchFound =
          foundPosts.find((fp) => targetLost && fp.category === targetLost.category) || foundPosts[0];
        defFound = matchFound?.id || "";
      }

      setClaim(null);
      setMessages([]);
      setDeepJobStatus("");
      setDeepJobResult(null);
      setChallenge(null);
      setLostPostId(defLost);
      setFoundPostId(defFound);

      const lp = lostPosts.find((p) => p.id === defLost);
      if (lp && ["phone", "tablet", "laptop"].includes(lp.category)) {
        setVerifyTab("lockscreen");
      } else if (lp?.category === "wallet") {
        setVerifyTab("tier_a");
      } else {
        setVerifyTab("tier_b");
      }
    }
  }, [open, initialClaim, initialLostId, initialFoundId, lostPosts, foundPosts]);

  // Connect gated WS Masked Chat whenever claim is unlocked
  useEffect(() => {
    if (!open || !claim?.id || !claim?.chat_unlocked) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsStatus("closed");
      return undefined;
    }

    let cancelled = false;
    getClaimChat(claim.id)
      .then((hist) => {
        if (!cancelled && Array.isArray(hist)) {
          setMessages(hist);
        }
      })
      .catch(() => {});

    const client = new FynderWsClient(`/claims/${encodeURIComponent(claim.id)}`, {
      onStatusChange: (st) => {
        if (!cancelled) setWsStatus(st);
      },
      onMessage: (ev) => {
        if (cancelled || !ev) return;
        if (ev.type === "chat_unlocked" && Array.isArray(ev.history)) {
          setMessages(ev.history);
        } else if (ev.type === "chat_message") {
          setMessages((prev) => {
            if (prev.some((m) => m.id === ev.id)) return prev;
            return [...prev, ev];
          });
        } else if (ev.type === "deep_forensics_completed") {
          setDeepJobStatus("completed");
          setDeepJobResult(ev.result || null);
          setClaim((prev) => (prev ? { ...prev, deep_forensic_status: "completed" } : prev));
        } else if (ev.type === "handover_completed" || ev.type === "escrow_settled") {
          setClaim((prev) => (prev ? { ...prev, status: "handed_over", handover_ready: false } : prev));
        }
      }
    });

    wsRef.current = client;
    client.connect();

    return () => {
      cancelled = true;
      client.close();
      wsRef.current = null;
    };
  }, [open, claim?.id, claim?.chat_unlocked]);

  // Poll deep forensic worker job status in case worker finished before WS subscribed
  useEffect(() => {
    if (!open || !claim?.deep_forensic_job_id || deepJobStatus === "completed") return undefined;
    let cancelled = false;
    let tries = 0;

    const pollJob = async () => {
      try {
        const job = await getAsyncJob(claim.deep_forensic_job_id);
        if (cancelled) return;
        setDeepJobStatus(job.status);
        if (job.result) setDeepJobResult(job.result);
        if (job.status === "completed" || job.status === "dead_letter" || tries >= 8) {
          return;
        }
      } catch {
        return;
      }
      tries += 1;
      setTimeout(pollJob, 500);
    };

    const t = setTimeout(pollJob, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, claim?.deep_forensic_job_id, deepJobStatus]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const applyClaimResult = (res) => {
    setClaim(res);
    setDeepJobStatus(res.deep_forensic_status || "queued");
    setDeepJobResult(null);
    if (onClaimUpdated) onClaimUpdated(res);
  };

  const handleGenerateChallenge = async () => {
    if (!lostPostId) return;
    setError("");
    setLoading(true);
    try {
      const ch = await createLockscreenChallenge({
        lost_post_id: lostPostId,
        found_post_id: foundPostId || null,
        owner_id: auth?.user?.id || null
      });
      setChallenge(ch);
      setSubmittedOtp(ch.otp_code);
    } catch (err) {
      setError(err?.detail || err?.message || "Could not create lockscreen OTP challenge.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyLockscreen = async (e) => {
    e.preventDefault();
    if (!lostPostId || !foundPostId) {
      setError("Select both a Lost Post and a Found Post.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const res = await verifyLockscreen({
        lost_post_id: lostPostId,
        found_post_id: foundPostId,
        submitted_otp: submittedOtp.trim(),
        claimant_id: auth?.user?.id || "usr-citizen-ananya"
      });
      applyClaimResult(res);
    } catch (err) {
      setError(err?.detail || err?.message || "Lockscreen verification failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyMatch = async (e) => {
    e.preventDefault();
    if (!lostPostId || !foundPostId) {
      setError("Select both a Lost Post and a Found Post.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const payload = {
        lost_post_id: lostPostId,
        found_post_id: foundPostId,
        claimant_id: auth?.user?.id || "usr-citizen-ananya",
        simulate_upstream_failure: simulateOutage
      };
      if (verifyTab === "tier_a") {
        if (serialOrImei.trim()) payload.serial_or_imei = serialOrImei.trim();
        if (idLast4.trim()) {
          payload.id_last4 = idLast4.trim();
          payload.digilocker_verified = digilockerVerified;
        }
        if (smartTagId.trim()) payload.smart_tag_id = smartTagId.trim();
      } else {
        if (declaredContents.trim()) payload.declared_contents = declaredContents.trim();
        if (travelProofText.trim()) payload.travel_proof_text = travelProofText.trim();
        if (receiptText.trim()) payload.receipt_text = receiptText.trim();
      }
      const res = await verifyMatch(payload);
      applyClaimResult(res);
    } catch (err) {
      setError(err?.detail || err?.message || "Verification failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleSendChat = async (e) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || !claim?.id || !claim?.chat_unlocked) return;

    const payload = {
      sender_id: auth?.user?.id || "usr-citizen-ananya",
      sender_role: chatSenderRole,
      sender_alias:
        chatSenderRole === "finder"
          ? "Verified Finder"
          : auth?.user?.display_alias || "Verified Owner",
      body: text
    };

    setChatInput("");
    const sentViaWs = wsRef.current?.sendJson(payload);
    if (!sentViaWs) {
      try {
        const msg = await postClaimChat(claim.id, payload);
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      } catch (err) {
        setError(err?.detail || err?.message || "Failed to send chat message.");
      }
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="2-Tier Verification Scorecard & WS Masked Chat"
      subtitle="Hybrid Fast-Path (Tier A deterministic or Tier B 5-Signal >= 75/100) + Async Forensic Queue + Gated WS Meetup Chat"
      badge={
        claim ? (
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
              claim.chat_unlocked
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-rose-500/40 bg-rose-500/15 text-rose-300"
            }`}
          >
            {claim.chat_unlocked ? "VERIFIED • CHAT UNLOCKED" : "LOCKED / REJECTED"}
          </span>
        ) : null
      }
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Pair Selector */}
        <div className="grid gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Owner Lost Alert
            </span>
            <select
              value={lostPostId}
              onChange={(e) => setLostPostId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value="">Select lost item...</option>
              {lostPosts.map((lp) => (
                <option key={lp.id} value={lp.id}>
                  [{lp.category.toUpperCase()}] {lp.title} — ₹{lp.reward_inr}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Found Post (Zero-Leakage)
            </span>
            <select
              value={foundPostId}
              onChange={(e) => setFoundPostId(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value="">Select found item...</option>
              {foundPosts.map((fp) => (
                <option key={fp.id} value={fp.id}>
                  [{fp.category.toUpperCase()}] {fp.found_location} ({fp.status})
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Method Tabs */}
        <div className="flex flex-wrap gap-2">
          {[
            { id: "lockscreen", label: "Tier A: Lockscreen OTP", icon: KeyRound },
            { id: "tier_a", label: "Tier A: IMEI / DigiLocker / Smart QR", icon: ShieldCheck },
            { id: "tier_b", label: "Tier B: 5-Signal Forensic AI (>=75)", icon: Sparkles }
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setVerifyTab(id)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                verifyTab === id
                  ? "border-cyan-400 bg-cyan-500/15 text-cyan-200"
                  : "border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        {/* Verification Form */}
        {verifyTab === "lockscreen" && (
          <form
            onSubmit={handleVerifyLockscreen}
            className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-white">Live Lockscreen OTP Challenge</div>
                <p className="text-[11px] text-slate-400">
                  Owner pushes code via Apple Lost Mode / Google Find Hub; finder reads code off lockscreen.
                </p>
              </div>
              <button
                type="button"
                onClick={handleGenerateChallenge}
                disabled={loading || !lostPostId}
                className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50"
              >
                1. Generate Lockscreen OTP
              </button>
            </div>

            {challenge && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-500/30 bg-cyan-950/30 px-3 py-2 text-xs">
                <span>
                  Active Challenge OTP:{" "}
                  <strong className="font-mono text-sm text-cyan-300">{challenge.otp_code}</strong>
                </span>
                <span className="text-[11px] text-slate-400">Challenge ID: {challenge.challenge_id}</span>
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                required
                value={submittedOtp}
                onChange={(e) => setSubmittedOtp(e.target.value.toUpperCase())}
                placeholder="Enter lockscreen OTP (e.g. FYN-7391)"
                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {loading ? "Verifying..." : "2. Confirm Lockscreen OTP"}
              </button>
            </div>
          </form>
        )}

        {verifyTab === "tier_a" && (
          <form
            onSubmit={handleVerifyMatch}
            className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Serial / IMEI</span>
                <input
                  type="text"
                  value={serialOrImei}
                  onChange={(e) => setSerialOrImei(e.target.value)}
                  placeholder="358888123456789"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Wallet / ID Last-4</span>
                <input
                  type="text"
                  value={idLast4}
                  onChange={(e) => setIdLast4(e.target.value)}
                  placeholder="4821"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-slate-300">FYNDER Smart Tag ID</span>
                <input
                  type="text"
                  value={smartTagId}
                  onChange={(e) => setSmartTagId(e.target.value.toUpperCase())}
                  placeholder={selectedLost?.smart_tag_id || "FYN-TAG-CMRL01"}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={digilockerVerified}
                  onChange={(e) => setDigilockerVerified(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-cyan-500"
                />
                DigiLocker Identity Verified
              </label>
              <button
                type="submit"
                disabled={loading}
                className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                {loading ? "Running Tier A Proof..." : "Run Tier A Deterministic Verification"}
              </button>
            </div>
          </form>
        )}

        {verifyTab === "tier_b" && (
          <form
            onSubmit={handleVerifyMatch}
            className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Declared Contents Override</span>
                <input
                  type="text"
                  value={declaredContents}
                  onChange={(e) => setDeclaredContents(e.target.value)}
                  placeholder="Uses owner post if blank"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Travel Proof Override</span>
                <input
                  type="text"
                  value={travelProofText}
                  onChange={(e) => setTravelProofText(e.target.value)}
                  placeholder="CMRL Metro / IRCTC / Cab"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Receipt OCR Override</span>
                <input
                  type="text"
                  value={receiptText}
                  onChange={(e) => setReceiptText(e.target.value)}
                  placeholder="Brand GST Tax Invoice Paid"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-amber-300">
                <input
                  type="checkbox"
                  checked={simulateOutage}
                  onChange={(e) => setSimulateOutage(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-amber-500"
                />
                Simulate Gemini 503 Outage (Tests Retries + Circuit Breaker Fallback)
              </label>
              <button
                type="submit"
                disabled={loading}
                className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                {loading ? "Scoring 5 Signals..." : "Run Tier B 5-Signal Forensic Score"}
              </button>
            </div>
          </form>
        )}

        {/* Scorecard Result */}
        {claim && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/75 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  {claim.verification_tier === "tier_a"
                    ? "Tier A Deterministic Result"
                    : "Tier B 5-Signal Forensic Scorecard"}
                </div>
                <span className="font-mono text-sm font-bold text-white tabular-nums">
                  {claim.total_score} / 100
                </span>
              </div>

              {claim.verification_tier === "tier_a" && claim.tier_a_result && (
                <div
                  className={`rounded-lg border p-3 text-xs ${
                    claim.tier_a_result.ceir_status === "stolen_ceir"
                      ? "border-rose-500/50 bg-rose-500/15 text-rose-200"
                      : claim.tier_a_result.passed
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                        : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {claim.tier_a_result.ceir_status === "stolen_ceir" ? (
                      <ShieldAlert className="h-4 w-4 text-rose-400" />
                    ) : claim.tier_a_result.passed ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                    )}
                    <span>
                      Method: {claim.tier_a_result.method || "none"} &bull; CEIR:{" "}
                      {claim.tier_a_result.ceir_status}
                    </span>
                  </div>
                  <p className="mt-1">{claim.tier_a_result.details}</p>
                </div>
              )}

              {claim.verification_tier === "tier_b" && claim.tier_b_breakdown && (
                <div className="space-y-2.5">
                  <div
                    className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                      claim.tier_b_breakdown.temporal_gate_passed
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                        : "border-rose-500/50 bg-rose-500/15 text-rose-200"
                    }`}
                  >
                    {claim.tier_b_breakdown.temporal_gate_passed ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    )}
                    <div>
                      <div className="font-semibold">
                        1. Hidden Temporal Causality Gate:{" "}
                        {claim.tier_b_breakdown.temporal_gate_passed ? "HARD PASS" : "HARD FAIL"}
                      </div>
                      <div className="text-[11px] opacity-90">{claim.tier_b_breakdown.temporal_reason}</div>
                    </div>
                  </div>

                  <SignalBar
                    label="2. Interior / Hidden Contents Vision"
                    score={claim.tier_b_breakdown.interior_score}
                    max={35}
                  />
                  <SignalBar
                    label="3. CLIP + DINOv2 Visual Twin"
                    score={claim.tier_b_breakdown.visual_twin_score}
                    max={25}
                  />
                  <SignalBar
                    label="4. Proof of Travel / Presence OCR"
                    score={claim.tier_b_breakdown.travel_ocr_score}
                    max={20}
                  />
                  <SignalBar
                    label="5. Purchase Receipt / Warranty OCR"
                    score={claim.tier_b_breakdown.receipt_ocr_score}
                    max={20}
                  />
                </div>
              )}

              {/* Resilience + Async Worker Badges */}
              <div className="flex flex-wrap gap-2 border-t border-slate-800 pt-2.5 text-[11px]">
                <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300">
                  Mode: <strong className="text-cyan-300">{claim.execution_mode}</strong>
                </span>
                {claim.resilience_meta?.circuit_breaker?.state && (
                  <span className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300">
                    Breaker:{" "}
                    <strong
                      className={
                        claim.resilience_meta.circuit_breaker.state === "OPEN"
                          ? "text-rose-300"
                          : "text-emerald-300"
                      }
                    >
                      {claim.resilience_meta.circuit_breaker.state}
                    </strong>
                  </span>
                )}
                {claim.deep_forensic_job_id && (
                  <span className="flex items-center gap-1 rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-1 text-indigo-200">
                    <Cpu className="h-3 w-3" />
                    Deep Worker ({claim.deep_forensic_job_id.slice(-6)}):{" "}
                    <strong>{deepJobStatus || claim.deep_forensic_status}</strong>
                    {deepJobResult?.anti_spoof_confidence
                      ? ` (${Math.round(deepJobResult.anti_spoof_confidence * 100)}%)`
                      : ""}
                  </span>
                )}
              </div>

              {claim.chat_unlocked && onOpenHandover && (
                <button
                  type="button"
                  onClick={() => onOpenHandover(claim)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
                >
                  <QrCode className="h-4 w-4" />
                  Open Dual-QR Handover &amp; 14-Day Escrow Release
                </button>
              )}
            </div>

            {/* Gated WebSocket Masked Chat */}
            <div className="flex h-[360px] flex-col rounded-xl border border-slate-800 bg-slate-950/75">
              <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  {claim.chat_unlocked ? (
                    <Unlock className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 text-rose-400" />
                  )}
                  <MessageSquare className="h-3.5 w-3.5 text-cyan-400" />
                  Gated WS Masked Chat
                </div>
                <span className="flex items-center gap-1 rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-mono text-slate-300">
                  <Wifi
                    className={`h-3 w-3 ${
                      wsStatus === "open"
                        ? "text-emerald-400"
                        : wsStatus === "reconnecting" || wsStatus === "connecting"
                          ? "text-amber-400"
                          : "text-slate-500"
                    }`}
                  />
                  {claim.chat_unlocked ? `WS: ${wsStatus}` : "LOCKED"}
                </span>
              </div>

              {!claim.chat_unlocked ? (
                <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-slate-400">
                  <Lock className="mb-2 h-8 w-8 text-rose-400/80" />
                  <div className="font-semibold text-slate-200">Masked Chat Gated</div>
                  <p className="mt-1 max-w-xs">
                    Chat unlocks automatically only after a Tier A deterministic proof passes OR Tier B reaches
                    &ge; 75/100 with Temporal Causality PASS.
                  </p>
                </div>
              ) : (
                <>
                  <div className="border-b border-slate-800/80 bg-slate-900/60 px-3 py-1.5 text-[10px] text-slate-400">
                    Zero-Leakage Guard: Phone numbers &amp; emails typed here are auto-masked in transit.
                  </div>
                  <div className="flex-1 space-y-2 overflow-y-auto p-3">
                    {messages.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-500">
                        Chat unlocked. Coordinate direct physical meetup at a transit desk or public lobby.
                      </div>
                    ) : (
                      messages.map((m) => (
                        <div
                          key={m.id}
                          className={`max-w-[88%] rounded-xl px-3 py-2 text-xs ${
                            m.sender_role === "finder"
                              ? "ml-auto border border-emerald-500/30 bg-emerald-950/40 text-emerald-100"
                              : "border border-slate-700 bg-slate-900 text-slate-100"
                          }`}
                        >
                          <div className="mb-0.5 flex items-center justify-between gap-3 text-[10px] text-slate-400">
                            <span className="font-semibold text-cyan-300">
                              {m.sender_alias} ({m.sender_role})
                            </span>
                            <span>{m.sent_at ? new Date(m.sent_at).toLocaleTimeString() : ""}</span>
                          </div>
                          <div className="break-words">{m.body}</div>
                        </div>
                      ))
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  <form onSubmit={handleSendChat} className="border-t border-slate-800 p-2.5">
                    <div className="flex items-center gap-2">
                      <select
                        value={chatSenderRole}
                        onChange={(e) => setChatSenderRole(e.target.value)}
                        aria-label="Chat sender role"
                        className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-[11px] text-slate-200 focus:outline-none"
                      >
                        <option value="owner">As Owner</option>
                        <option value="finder">As Finder</option>
                      </select>
                      <input
                        type="text"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder="Meet near CMRL Gate B helpdesk..."
                        className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!chatInput.trim()}
                        aria-label="Send message"
                        className="rounded-lg bg-cyan-500 p-2 text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
                      >
                        <Send className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </form>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
