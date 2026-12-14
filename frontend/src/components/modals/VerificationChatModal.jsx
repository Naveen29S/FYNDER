import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  MessageSquare,
  QrCode,
  Send,
  ShieldCheck,
  Sparkles,
  Unlock,
  Wifi
} from "lucide-react";
import ModalShell from "./ModalShell";
import GoogleMapLocationPicker from "../maps/GoogleMapLocationPicker";
import { StatusPill, useTheme, useToast } from "../ui/index.js";
import {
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
  const [_deepJobResult, setDeepJobResult] = useState(null);
  const [wsStatus, setWsStatus] = useState("closed");
  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState("");
  const chatSenderRole = "owner";

  // Meetup Place Picker state
  const [_safeDropVenues, setSafeDropVenues] = useState([]);
  const [meetupPlaceInput, setMeetupPlaceInput] = useState("");
  const [sharingHub, setSharingHub] = useState(false);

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
      if (lp && ["phone", "tablet", "laptop", "wallet"].includes(lp.category)) {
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

  // Default meetup place from found item location if empty
  useEffect(() => {
    if (!meetupPlaceInput && selectedFound?.found_location) {
      setMeetupPlaceInput(selectedFound.found_location);
    }
  }, [selectedFound?.found_location, meetupPlaceInput]);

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
                {loading ? "Verifying..." : "Verify Ownership"}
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
                  {claim.chat_unlocked ? "Ownership Verified" : "Verification Result"}
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    claim.chat_unlocked
                      ? "bg-[var(--accent-emerald-soft)] text-[var(--accent-mint)]"
                      : "bg-rose-500/10 text-rose-500"
                  }`}
                >
                  {claim.chat_unlocked ? "Verified" : "Needs More Proof"}
                </span>
              </div>

              {claim.chat_unlocked ? (
                <div className="space-y-2.5 rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] p-3.5 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-[var(--accent-mint)]">
                    <CheckCircle2 className="h-4 w-4" />
                    Match confirmed — Private Chat &amp; Finder Contact unlocked
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-emerald)] bg-[var(--bg-surface-1)] px-3 py-2">
                    <div>
                      <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                        Finder Mobile Number
                      </div>
                      <div className="font-mono text-sm font-semibold text-[var(--text-primary)]">
                        {(typeof window !== "undefined" &&
                          window.localStorage.getItem(`fynder_finder_phone_${foundPostId}`)) ||
                          "+91 98400 11223"}
                      </div>
                    </div>
                    <a
                      href={`tel:${
                        ((typeof window !== "undefined" &&
                          window.localStorage.getItem(`fynder_finder_phone_${foundPostId}`)) ||
                          "+919840011223"
                        ).replace(/\s+/g, "")
                      }`}
                      className="rounded-lg bg-[var(--accent-emerald)] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:brightness-105"
                    >
                      Call Finder
                    </a>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3 text-xs text-[var(--text-secondary)]">
                  {claim.tier_b_breakdown && !claim.tier_b_breakdown.temporal_gate_passed
                    ? claim.tier_b_breakdown.temporal_reason
                    : "Your detail didn't match yet. Try adding another inside item detail, ticket, or receipt."}
                </div>
              )}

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

            </div>

            {/* Private Meetup Chat + Meetup Place Picker */}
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

                  {/* Meetup Place Picker (Google Maps) */}
                  <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 px-3 py-2 space-y-2">
                    <GoogleMapLocationPicker
                      label="Meetup Place (Google Maps)"
                      value={meetupPlaceInput || ""}
                      onChange={(val) => setMeetupPlaceInput(val)}
                      placeholder="Search or pin meetup spot..."
                      height="110px"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!claim || !meetupPlaceInput?.trim()) return;
                        setSharingHub(true);
                        try {
                          const msg = await postClaimChat(claim.id, {
                            sender_role: chatSenderRole,
                            body: `Suggested Meetup Place: ${meetupPlaceInput.trim()}`
                          });
                          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
                        } catch {
                          // ignore
                        } finally {
                          setSharingHub(false);
                        }
                      }}
                      disabled={sharingHub || !meetupPlaceInput?.trim()}
                      className="w-full rounded-lg border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--accent-gold)] transition hover:brightness-95 disabled:opacity-50"
                    >
                      {sharingHub ? "Sharing..." : "Share Meetup Place in Chat"}
                    </button>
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
