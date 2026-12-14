import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  KeyRound,
  Lock,
  MapPin,
  MessageSquare,
  QrCode,
  Scale,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Unlock,
  Wifi
} from "lucide-react";
import ModalShell from "./ModalShell";
import { StatusPill, useTheme, useToast } from "../ui/index.js";
import {
  createDispute,
  createLockscreenChallenge,
  fetchSafeDropVenues,
  getAsyncJob,
  getClaimChat,
  postClaimChat,
  verifyLockscreen,
  verifyMatch
} from "../../services/api";
import { FynderWsClient } from "../../services/ws";

const ForensicScanner3D = lazy(() =>
  import("../three/ForensicScanner3D.jsx").then((mod) => ({
    default: mod.ForensicScanner3D
  }))
);

const MAX_CLAIM_ATTEMPTS = 3;

function SignalBar({ label, score, max }) {
  const pct = max > 0 ? Math.min(100, Math.round((score / max) * 100)) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--text-secondary)]">{label}</span>
        <span className="font-mono text-[var(--text-primary)] tabular-nums">
          {score} / {max}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-surface-2)]">
        <div
          className={`h-full rounded-full transition-all ${
            pct >= 75
              ? "bg-[var(--accent-emerald)]"
              : pct >= 40
                ? "bg-[var(--accent-primary)]"
                : "bg-[var(--accent-gold)]"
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
  const { lowPowerMode } = useTheme();
  const toast = useToast();

  const [lostPostId, setLostPostId] = useState("");
  const [foundPostId, setFoundPostId] = useState("");
  const [verifyTab, setVerifyTab] = useState("tier_b"); // "lockscreen" | "tier_a" | "tier_b"

  // Lockscreen Code state
  const [challenge, setChallenge] = useState(null);
  const [submittedOtp, setSubmittedOtp] = useState("");

  // Quick Match inputs
  const [serialOrImei, setSerialOrImei] = useState("");
  const [idLast4, setIdLast4] = useState("");
  const [digilockerVerified, setDigilockerVerified] = useState(true);
  const [smartTagId, setSmartTagId] = useState("");

  // Detail Check inputs
  const [declaredContents, setDeclaredContents] = useState("");
  const [travelProofText, setTravelProofText] = useState("");
  const [receiptText, setReceiptText] = useState("");
  const [simulateOutage, setSimulateOutage] = useState(false);

  // Claim + Anti-Probing Cooldown + Deep check + Chat state
  const [claim, setClaim] = useState(null);
  const [attemptMap, setAttemptMap] = useState({});
  const [cooldownState, setCooldownState] = useState({
    active: false,
    retryAfter: 0,
    detail: ""
  });
  const [deepJobStatus, setDeepJobStatus] = useState("");
  const [deepJobResult, setDeepJobResult] = useState(null);
  const [wsStatus, setWsStatus] = useState("closed");
  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState("");
  const [chatSenderRole, setChatSenderRole] = useState("owner");

  // Safe-Drop Meetup Point Picker state
  const [safeDropVenues, setSafeDropVenues] = useState([]);
  const [selectedSafeDropId, setSelectedSafeDropId] = useState("");
  const [sharingHub, setSharingHub] = useState(false);

  // Escalate Dispute state
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeReason, setDisputeReason] = useState("");
  const [disputeSubmitting, setDisputeSubmitting] = useState(false);
  const [submittedDispute, setSubmittedDispute] = useState(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const wsRef = useRef(null);
  const chatEndRef = useRef(null);
  const wasOpenRef = useRef(false);
  const lastInitKeyRef = useRef("");

  const selectedLost = useMemo(() => lostPosts.find((p) => p.id === lostPostId), [lostPosts, lostPostId]);
  const selectedFound = useMemo(() => foundPosts.find((p) => p.id === foundPostId), [foundPosts, foundPostId]);

  const pairKey = `${lostPostId || "none"}:${foundPostId || "none"}`;
  const backendClaimAttempts =
    claim && claim.lost_post_id === lostPostId && claim.found_post_id === foundPostId
      ? Number(claim.attempt_count ?? claim.resilience_meta?.attempt_count ?? 0)
      : 0;
  const currentAttempts = Math.min(
    MAX_CLAIM_ATTEMPTS,
    Math.max(attemptMap[pairKey] || 0, backendClaimAttempts)
  );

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
    setCooldownState({ active: false, retryAfter: 0, detail: "" });
    setDisputeOpen(false);
    setDisputeReason("");
    setSubmittedDispute(null);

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
      if (!initialClaim.chat_unlocked) {
        const initKeyPair = `${initialClaim.lost_post_id}:${initialClaim.found_post_id}`;
        const existingAttempt = Number(
          initialClaim.attempt_count ?? initialClaim.resilience_meta?.attempt_count ?? 1
        );
        setAttemptMap((prev) => ({
          ...prev,
          [initKeyPair]: Math.max(prev[initKeyPair] || 0, existingAttempt)
        }));
      }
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
            (lp) =>
              lp.status !== "recovered" &&
              lp.status !== "refunded" &&
              targetFound &&
              lp.category === targetFound.category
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

  // Load Safe-Drop Meetup Venues for Private Chat picker
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    fetchSafeDropVenues()
      .then((venues) => {
        if (cancelled || !Array.isArray(venues)) return;
        setSafeDropVenues(venues);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Keep selected Safe-Drop venue aligned with found post venue or first available hub
  useEffect(() => {
    if (safeDropVenues.length === 0) return;
    if (selectedSafeDropId && safeDropVenues.some((v) => v.id === selectedSafeDropId)) return;
    const matchedVenue = selectedFound?.venue_id
      ? safeDropVenues.find((v) => v.id === selectedFound.venue_id)
      : null;
    setSelectedSafeDropId(matchedVenue?.id || safeDropVenues[0].id);
  }, [safeDropVenues, selectedFound?.venue_id, selectedSafeDropId]);

  // Cooldown countdown timer when backend returns 429 Retry-After
  useEffect(() => {
    if (!cooldownState.active || cooldownState.retryAfter <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldownState((prev) => {
        if (prev.retryAfter <= 1) {
          return { ...prev, retryAfter: 0 };
        }
        return { ...prev, retryAfter: prev.retryAfter - 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownState.active, cooldownState.retryAfter]);

  // Connect Private Meetup Chat whenever claim is unlocked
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

  // Poll deep verification worker job status in case worker finished before WS subscribed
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
    setDisputeOpen(false);
    setSubmittedDispute(null);

    const resultPairKey = `${res.lost_post_id || lostPostId}:${res.found_post_id || foundPostId}`;
    if (res.chat_unlocked) {
      setCooldownState({ active: false, retryAfter: 0, detail: "" });
    } else {
      const serverAttempts = Number(res.attempt_count ?? res.resilience_meta?.attempt_count ?? 0);
      setAttemptMap((prev) => ({
        ...prev,
        [resultPairKey]: Math.min(MAX_CLAIM_ATTEMPTS, Math.max((prev[resultPairKey] || 0) + 1, serverAttempts))
      }));
    }

    if (onClaimUpdated) onClaimUpdated(res);
  };

  const handleVerificationError = (err, fallbackMessage) => {
    const msg = err?.detail || err?.message || fallbackMessage;
    if (err?.status === 429) {
      const retrySec = Math.max(0, Number(err?.retryAfter || err?.payload?.retry_after_seconds || 0));
      setAttemptMap((prev) => ({ ...prev, [pairKey]: MAX_CLAIM_ATTEMPTS }));
      setCooldownState({
        active: true,
        retryAfter: retrySec,
        detail: msg
      });
      toast.warning("Claim Cooldown Active (429)", msg);
    }
    setError(msg);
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
      setError(err?.detail || err?.message || "Could not create lockscreen verification code.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyLockscreen = async (e) => {
    e.preventDefault();
    if (!lostPostId || !foundPostId) {
      setError("Select both a Lost Item and a Found Item.");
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
      handleVerificationError(err, "Lockscreen verification failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyMatch = async (e) => {
    e.preventDefault();
    if (!lostPostId || !foundPostId) {
      setError("Select both a Lost Item and a Found Item.");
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
      handleVerificationError(err, "Verification failed.");
    } finally {
      setLoading(false);
    }
  };

  const dispatchChatText = async (text) => {
    const clean = text.trim();
    if (!clean || !claim?.id || !claim?.chat_unlocked) return false;

    const payload = {
      sender_id: auth?.user?.id || "usr-citizen-ananya",
      sender_role: chatSenderRole,
      sender_alias:
        chatSenderRole === "finder"
          ? "Verified Finder"
          : auth?.user?.display_alias || "Verified Owner",
      body: clean
    };

    const sentViaWs = wsRef.current?.sendJson(payload);
    if (!sentViaWs) {
      const msg = await postClaimChat(claim.id, payload);
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    }
    return true;
  };

  const handleSendChat = async (e) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text || !claim?.id || !claim?.chat_unlocked) return;

    setChatInput("");
    try {
      await dispatchChatText(text);
    } catch (err) {
      setError(err?.detail || err?.message || "Failed to send chat message.");
    }
  };

  const handleShareSafeDropHub = async () => {
    const venue = safeDropVenues.find((v) => v.id === selectedSafeDropId);
    if (!venue || !claim?.id || !claim?.chat_unlocked) return;

    const details = [
      venue.name,
      venue.city ? venue.city : null,
      venue.address ? venue.address : null,
      venue.operating_hours ? `Hours: ${venue.operating_hours}` : null
    ]
      .filter(Boolean)
      .join(" • ");

    const messageText = `Safe-Drop Meetup Hub Proposal: ${details} [Verified FYNDER Safe-Drop Counter]`;
    setSharingHub(true);
    try {
      await dispatchChatText(messageText);
      toast.success("Safe-Drop Hub Shared", `Proposed meetup at ${venue.name}.`);
    } catch (err) {
      const msg = err?.detail || err?.message || "Could not share Safe-Drop Hub in chat.";
      setError(msg);
      toast.error("Chat Share Failed", msg);
    } finally {
      setSharingHub(false);
    }
  };

  const handleEscalateDispute = async (e) => {
    e.preventDefault();
    if (!claim?.id) return;
    const reason = disputeReason.trim();
    if (reason.length < 5) {
      setError("Dispute reason must be at least 5 characters.");
      return;
    }

    setDisputeSubmitting(true);
    setError("");
    try {
      const created = await createDispute({
        claim_id: claim.id,
        reason
      });
      setSubmittedDispute(created);
      setDisputeReason("");
      setDisputeOpen(false);
      toast.success(
        "Dispute Escalated",
        `Dispute ${created.id} opened for ops & venue moderation review.`
      );
      if (onClaimUpdated) onClaimUpdated(claim);
    } catch (err) {
      const msg = err?.detail || err?.message || "Failed to escalate dispute.";
      setError(msg);
      toast.error("Dispute Failed", msg);
    } finally {
      setDisputeSubmitting(false);
    }
  };

  const scannerStatus = claim ? (claim.chat_unlocked ? "verified" : "rejected") : "scanning";
  const attemptTone =
    cooldownState.active || currentAttempts >= MAX_CLAIM_ATTEMPTS
      ? "danger"
      : currentAttempts >= 2
        ? "gold"
        : "emerald";

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Ownership Verification & Safe Chat"
      subtitle="Confirm ownership via Quick Match or Detail Check, then coordinate pickup at a verified Safe-Drop hub."
      badge={
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusPill tone={attemptTone} size="xs" dot={cooldownState.active} pulse={cooldownState.active}>
            Attempt {currentAttempts} / {MAX_CLAIM_ATTEMPTS}
          </StatusPill>
          {claim && (
            <StatusPill tone={claim.chat_unlocked ? "emerald" : "danger"} size="xs">
              {claim.chat_unlocked ? "VERIFIED • CHAT UNLOCKED" : "LOCKED / NEEDS MORE PROOF"}
            </StatusPill>
          )}
        </div>
      }
      maxWidth="max-w-4xl"
    >
      <div className="space-y-4">
        {/* Compact 3D Verification Header Strip */}
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/80 px-4 py-3 sm:flex-row">
          <div className="h-20 w-28 shrink-0 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[#0B1320]">
            <Suspense
              fallback={
                <div className="flex h-full w-full items-center justify-center font-mono text-[10px] text-teal-300/80">
                  SCAN...
                </div>
              }
            >
              <ForensicScanner3D
                status={scannerStatus}
                lowPowerMode={lowPowerMode}
                className="h-20 w-28"
              />
            </Suspense>
          </div>
          <div className="flex-1 text-center sm:text-left">
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                Verification Status
              </span>
              <StatusPill
                tone={
                  scannerStatus === "verified"
                    ? "emerald"
                    : scannerStatus === "rejected"
                      ? "danger"
                      : "info"
                }
                size="xs"
              >
                {scannerStatus}
              </StatusPill>
              <StatusPill tone={attemptTone} size="xs">
                {cooldownState.active
                  ? `Cooldown Active (${currentAttempts}/${MAX_CLAIM_ATTEMPTS})`
                  : `Attempt ${currentAttempts} / ${MAX_CLAIM_ATTEMPTS}`}
              </StatusPill>
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {scannerStatus === "verified"
                ? "Ownership confirmed. Private Meetup Chat, Safe-Drop Hub Picker & Pickup QR are now unlocked."
                : scannerStatus === "rejected"
                  ? "Evidence did not reach the ownership threshold (75/100). Chat stays locked to protect privacy."
                  : "Verify ownership with a Quick Match code or Detail Check to unlock Safe-Drop pickup."}
            </p>
          </div>
        </div>

        {/* 429 Anti-Probing Cooldown Feedback Banner */}
        {cooldownState.active && (
          <div
            role="alert"
            className="flex flex-col justify-between gap-2 rounded-2xl border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-4 py-3 text-xs text-[var(--text-primary)] sm:flex-row sm:items-center"
          >
            <div className="flex items-start gap-2.5">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-gold)]" />
              <div>
                <div className="font-semibold text-[var(--accent-gold)]">
                  Verification Cooldown Active (Attempt {MAX_CLAIM_ATTEMPTS} / {MAX_CLAIM_ATTEMPTS})
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{cooldownState.detail}</p>
              </div>
            </div>
            {cooldownState.retryAfter > 0 && (
              <span className="shrink-0 self-start rounded-full border border-[var(--border-gold)] bg-[var(--bg-surface-1)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--accent-gold)] tabular-nums sm:self-auto">
                Retry in {cooldownState.retryAfter}s
              </span>
            )}
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        {/* Pair Selector — hidden when user clicked an exact item or claim */}
        {initialClaim || initialLostId || initialFoundId ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5 font-medium text-[var(--text-primary)]">
              <span className="truncate max-w-[260px]">{selectedLost?.title || "Lost Item"}</span>
              <span className="text-[var(--text-muted)]">↔</span>
              <span className="truncate max-w-[260px] text-[var(--text-secondary)]">
                {selectedFound?.found_location || "Found Item"}
              </span>
            </div>
            {selectedLost?.reward_inr > 0 && (
              <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
                ₹{selectedLost.reward_inr} Reward
              </span>
            )}
          </div>
        ) : (
          <div className="grid gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3.5 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                Owner Lost Item
              </span>
              <select
                value={lostPostId}
                onChange={(e) => setLostPostId(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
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
              <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                Found Item (Blurred Preview)
              </span>
              <select
                value={foundPostId}
                onChange={(e) => setFoundPostId(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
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
        )}

        {/* Method Tabs */}
        <div className="flex flex-wrap gap-2">
          {[
            { id: "lockscreen", label: "Quick Match: Lockscreen Code", icon: KeyRound },
            { id: "tier_a", label: "Quick Match: Serial / ID / Smart QR", icon: ShieldCheck },
            { id: "tier_b", label: "Detail Check: Photos & Receipts", icon: Sparkles }
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setVerifyTab(id)}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                verifyTab === id
                  ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
            className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">Live Lockscreen Code Check</div>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Owner pushes a code via Apple Lost Mode / Google Find Hub; finder reads it from the lockscreen.
                </p>
              </div>
              <button
                type="button"
                onClick={handleGenerateChallenge}
                disabled={loading || !lostPostId}
                className="rounded-xl border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-gold)] transition hover:brightness-95 disabled:opacity-50"
              >
                1. Generate Lockscreen Code
              </button>
            </div>

            {challenge && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] px-3 py-2 text-xs">
                <span className="text-[var(--text-primary)]">
                  Active Code:{" "}
                  <strong className="font-mono text-sm text-[var(--accent-mint)]">{challenge.otp_code}</strong>
                </span>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  ID: {challenge.challenge_id}
                </span>
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                required
                value={submittedOtp}
                onChange={(e) => setSubmittedOtp(e.target.value.toUpperCase())}
                placeholder="Enter lockscreen code (e.g. FYN-7391)"
                className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-emerald)] focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading}
                className="rounded-xl bg-[var(--accent-emerald)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-105 disabled:opacity-50"
              >
                {loading ? "Checking..." : "2. Confirm Lockscreen Code"}
              </button>
            </div>
          </form>
        )}

        {verifyTab === "tier_a" && (
          <form
            onSubmit={handleVerifyMatch}
            className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-4"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">Serial / IMEI</span>
                <input
                  type="text"
                  value={serialOrImei}
                  onChange={(e) => setSerialOrImei(e.target.value)}
                  placeholder="358888123456789"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">Wallet / ID Last-4</span>
                <input
                  type="text"
                  value={idLast4}
                  onChange={(e) => setIdLast4(e.target.value)}
                  placeholder="4821"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">FYNDER Smart Tag ID</span>
                <input
                  type="text"
                  value={smartTagId}
                  onChange={(e) => setSmartTagId(e.target.value.toUpperCase())}
                  placeholder={selectedLost?.smart_tag_id || "FYN-TAG-CMRL01"}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={digilockerVerified}
                  onChange={(e) => setDigilockerVerified(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-subtle)] bg-[var(--bg-surface-1)] text-[var(--accent-emerald)]"
                />
                DigiLocker Identity Verified
              </label>
              <button
                type="submit"
                disabled={loading}
                className="rounded-xl bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--text-inverse)] transition hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
              >
                {loading ? "Checking Quick Match..." : "Run Quick Match Check"}
              </button>
            </div>
          </form>
        )}

        {verifyTab === "tier_b" && (
          <form
            onSubmit={handleVerifyMatch}
            className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-4"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">Inside Contents Note</span>
                <input
                  type="text"
                  value={declaredContents}
                  onChange={(e) => setDeclaredContents(e.target.value)}
                  placeholder="Uses lost post if blank"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">Travel Ticket Note</span>
                <input
                  type="text"
                  value={travelProofText}
                  onChange={(e) => setTravelProofText(e.target.value)}
                  placeholder="CMRL Metro / IRCTC / Cab"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">Purchase Receipt Note</span>
                <input
                  type="text"
                  value={receiptText}
                  onChange={(e) => setReceiptText(e.target.value)}
                  placeholder="Brand GST Tax Invoice Paid"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-[var(--accent-gold)]">
                <input
                  type="checkbox"
                  checked={simulateOutage}
                  onChange={(e) => setSimulateOutage(e.target.checked)}
                  className="h-4 w-4 rounded border-[var(--border-gold)] bg-[var(--bg-surface-1)] text-[var(--accent-gold)]"
                />
                Simulate AI Outage (Tests Fallback Scoring)
              </label>
              <button
                type="submit"
                disabled={loading}
                className="rounded-xl bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--text-inverse)] transition hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
              >
                {loading ? "Checking Details..." : "Run Detail Check Score"}
              </button>
            </div>
          </form>
        )}

        {/* Scorecard Result + Dispute Escalation + Private Meetup Chat */}
        {claim && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {claim.verification_tier === "tier_a"
                    ? "Quick Match Result"
                    : "Ownership Detail Check"}
                </div>
                <span className="font-mono text-sm font-bold text-[var(--accent-primary)] tabular-nums">
                  {claim.total_score} / 100
                </span>
              </div>

              {claim.verification_tier === "tier_a" && claim.tier_a_result && (
                <div
                  className={`rounded-xl border p-3 text-xs ${
                    claim.tier_a_result.ceir_status === "stolen_ceir"
                      ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-200"
                      : claim.tier_a_result.passed
                        ? "border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] text-[var(--text-primary)]"
                        : "border-[var(--border-gold)] bg-[var(--accent-gold-soft)] text-[var(--text-primary)]"
                  }`}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    {claim.tier_a_result.ceir_status === "stolen_ceir" ? (
                      <ShieldAlert className="h-4 w-4 text-rose-500" />
                    ) : claim.tier_a_result.passed ? (
                      <CheckCircle2 className="h-4 w-4 text-[var(--accent-emerald)]" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-[var(--accent-gold)]" />
                    )}
                    <span>
                      Method: {claim.tier_a_result.method || "none"} &bull; Device Check:{" "}
                      {claim.tier_a_result.ceir_status === "stolen_ceir" ? "Flagged" : "Device Clear"}
                    </span>
                  </div>
                  <p className="mt-1 text-[var(--text-secondary)]">{claim.tier_a_result.details}</p>
                </div>
              )}

              {claim.verification_tier === "tier_b" && claim.tier_b_breakdown && (
                <div className="space-y-2.5">
                  <div
                    className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                      claim.tier_b_breakdown.temporal_gate_passed
                        ? "border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] text-[var(--text-primary)]"
                        : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-200"
                    }`}
                  >
                    {claim.tier_b_breakdown.temporal_gate_passed ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-emerald)]" />
                    ) : (
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                    )}
                    <div>
                      <div className="font-semibold">
                        1. Photo Timeline Check:{" "}
                        {claim.tier_b_breakdown.temporal_gate_passed ? "PASS" : "NEEDS REVIEW"}
                      </div>
                      <div className="text-[11px] opacity-90">{claim.tier_b_breakdown.temporal_reason}</div>
                    </div>
                  </div>

                  <SignalBar
                    label="2. Inside Contents Match"
                    score={claim.tier_b_breakdown.interior_score}
                    max={35}
                  />
                  <SignalBar
                    label="3. Photo Visual Match"
                    score={claim.tier_b_breakdown.visual_twin_score}
                    max={25}
                  />
                  <SignalBar
                    label="4. Travel / Presence Ticket"
                    score={claim.tier_b_breakdown.travel_ocr_score}
                    max={20}
                  />
                  <SignalBar
                    label="5. Purchase Receipt"
                    score={claim.tier_b_breakdown.receipt_ocr_score}
                    max={20}
                  />
                </div>
              )}

              {/* Status & Async Worker Badges */}
              <div className="flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-[11px]">
                <span className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2 py-1 text-[var(--text-secondary)]">
                  Mode: <strong className="text-[var(--accent-primary)]">{claim.execution_mode}</strong>
                </span>
                {claim.resilience_meta?.circuit_breaker?.state && (
                  <span className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2 py-1 text-[var(--text-secondary)]">
                    Service:{" "}
                    <strong
                      className={
                        claim.resilience_meta.circuit_breaker.state === "OPEN"
                          ? "text-rose-500"
                          : "text-[var(--accent-mint)]"
                      }
                    >
                      {claim.resilience_meta.circuit_breaker.state}
                    </strong>
                  </span>
                )}
                {claim.deep_forensic_job_id && (
                  <span className="flex items-center gap-1 rounded-lg border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] px-2 py-1 text-[var(--accent-mint)]">
                    <Cpu className="h-3 w-3" />
                    Deep Check (<span className="font-mono">{claim.deep_forensic_job_id.slice(-6)}</span>):{" "}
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
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent-mint)] transition hover:brightness-95"
                >
                  <QrCode className="h-4 w-4" />
                  Open Pickup QR &amp; Protected Reward
                </button>
              )}

              {/* Compact Escalate Dispute Control */}
              <div className="border-t border-[var(--border-subtle)] pt-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setDisputeOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-gold)] transition hover:brightness-95"
                  >
                    <Scale className="h-3.5 w-3.5" />
                    {disputeOpen ? "Close Dispute Form" : "Escalate Dispute"}
                  </button>

                  {submittedDispute && (
                    <StatusPill tone="gold" size="xs">
                      Dispute {submittedDispute.id} ({submittedDispute.status})
                    </StatusPill>
                  )}
                </div>

                {disputeOpen && (
                  <form
                    onSubmit={handleEscalateDispute}
                    className="mt-2.5 space-y-2 rounded-xl border border-[var(--border-gold)] bg-[var(--bg-surface-2)] p-3"
                  >
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                        Dispute Reason (Staff &amp; Moderation Review)
                      </span>
                      <textarea
                        rows={2}
                        required
                        minLength={5}
                        maxLength={2000}
                        value={disputeReason}
                        onChange={(e) => setDisputeReason(e.target.value)}
                        placeholder="Describe ownership challenge, meetup no-show, or reward issue..."
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-gold)] focus:outline-none"
                      />
                    </label>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setDisputeOpen(false)}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={disputeSubmitting || disputeReason.trim().length < 5}
                        className="rounded-lg bg-[var(--accent-gold)] px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-[var(--accent-gold-hover)] disabled:opacity-50"
                      >
                        {disputeSubmitting ? "Escalating..." : "Submit Dispute"}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>

            {/* Private Meetup Chat + Safe-Drop Meetup Picker */}
            <div className="flex h-[420px] flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] shadow-sm">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                  {claim.chat_unlocked ? (
                    <Unlock className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 text-rose-500" />
                  )}
                  <MessageSquare className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  Private Meetup Chat
                </div>
                <span className="flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                  <Wifi
                    className={`h-3 w-3 ${
                      wsStatus === "open"
                        ? "text-[var(--accent-emerald)]"
                        : wsStatus === "reconnecting" || wsStatus === "connecting"
                          ? "text-[var(--accent-gold)]"
                          : "text-[var(--text-muted)]"
                    }`}
                  />
                  {claim.chat_unlocked ? (wsStatus === "open" ? "Connected" : wsStatus) : "Locked"}
                </span>
              </div>

              {!claim.chat_unlocked ? (
                <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-[var(--text-muted)]">
                  <Lock className="mb-2 h-8 w-8 text-rose-400" />
                  <div className="font-semibold text-[var(--text-primary)]">Private Chat Locked</div>
                  <p className="mt-1 max-w-xs text-[var(--text-secondary)]">
                    Chat unlocks automatically once Quick Match passes or Detail Check reaches 75/100 with a valid
                    photo timeline.
                  </p>
                </div>
              ) : (
                <>
                  <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 px-3 py-1.5 text-[10px] text-[var(--text-muted)]">
                    Privacy Guard: Phone numbers, emails &amp; UPI IDs typed here are automatically hidden.
                  </div>

                  {/* Safe-Drop Meetup Point Picker */}
                  <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 px-3 py-2">
                    <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-mint)]">
                      <MapPin className="h-3 w-3" />
                      Safe-Drop Meetup Point
                    </div>
                    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                      <select
                        aria-label="Safe-Drop Meetup Point"
                        value={selectedSafeDropId}
                        onChange={(e) => setSelectedSafeDropId(e.target.value)}
                        disabled={safeDropVenues.length === 0}
                        className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none disabled:opacity-50"
                      >
                        {safeDropVenues.length === 0 ? (
                          <option value="">Loading Safe-Drop hubs...</option>
                        ) : (
                          safeDropVenues.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name}
                              {v.city ? ` (${v.city})` : ""}
                            </option>
                          ))
                        )}
                      </select>
                      <button
                        type="button"
                        onClick={handleShareSafeDropHub}
                        disabled={sharingHub || !selectedSafeDropId}
                        className="shrink-0 rounded-lg border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--accent-gold)] transition hover:brightness-95 disabled:opacity-50"
                      >
                        {sharingHub ? "Sharing..." : "Share Safe-Drop Hub in Chat"}
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 space-y-2 overflow-y-auto p-3">
                    {messages.length === 0 ? (
                      <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                        Chat unlocked. Pick a Safe-Drop Hub above or coordinate a public meetup below.
                      </div>
                    ) : (
                      messages.map((m) => (
                        <div
                          key={m.id}
                          className={`max-w-[88%] rounded-xl px-3 py-2 text-xs ${
                            m.sender_role === "finder"
                              ? "ml-auto border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] text-[var(--text-primary)]"
                              : "border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)]"
                          }`}
                        >
                          <div className="mb-0.5 flex items-center justify-between gap-3 text-[10px] text-[var(--text-muted)]">
                            <span className="font-semibold text-[var(--accent-primary)]">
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

                  <form onSubmit={handleSendChat} className="border-t border-[var(--border-subtle)] p-2.5">
                    <div className="flex items-center gap-2">
                      <select
                        value={chatSenderRole}
                        onChange={(e) => setChatSenderRole(e.target.value)}
                        aria-label="Chat sender role"
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2 py-1.5 text-[11px] text-[var(--text-primary)] focus:outline-none"
                      >
                        <option value="owner">As Owner</option>
                        <option value="finder">As Finder</option>
                      </select>
                      <input
                        type="text"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder="Meet near CMRL Gate B helpdesk..."
                        className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!chatInput.trim()}
                        aria-label="Send message"
                        className="rounded-lg bg-[var(--accent-primary)] p-2 text-[var(--text-inverse)] transition hover:bg-[var(--accent-primary-hover)] disabled:opacity-40"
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
