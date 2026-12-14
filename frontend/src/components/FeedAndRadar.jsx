import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Camera,
  CheckCircle2,
  Coins,
  EyeOff,
  Filter,
  Lock,
  MapPin,
  PlusCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  WifiOff
} from "lucide-react";
import { CATEGORIES, createFoundPost, getAiMatchCandidates, resolveMediaUrl } from "../services/api";
import { hasFirebaseConfig, subscribeCollection } from "../services/firebase";
import { listOfflineReports, removeOfflineReport } from "../services/offlineQueue";
import { GlassCard, GoldButton, StatusPill, useToast } from "./ui/index.js";

// Valid 1x1 transparent PNG fallback when an offline queued entry only persisted filename metadata
const FALLBACK_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function createOfflineImageBlob(filename = "offline-found-sync.png") {
  const binary = atob(FALLBACK_PNG_BASE64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: "image/png" });
  if (typeof File !== "undefined") {
    return new File([blob], filename, { type: "image/png" });
  }
  return blob;
}

function inferCity(item) {
  if (item?.city) return item.city;
  const hay = `${item?.lost_location || ""} ${item?.found_location || ""} ${item?.venue_id || ""}`.toLowerCase();
  if (hay.includes("bengaluru") || hay.includes("bangalore") || hay.includes("kempegowda")) {
    return "Bengaluru";
  }
  if (
    hay.includes("chennai") ||
    hay.includes("cmrl") ||
    hay.includes("iitm") ||
    hay.includes("mas") ||
    hay.includes("egmore") ||
    hay.includes("express")
  ) {
    return "Chennai";
  }
  return "";
}

function statusTone(status) {
  switch (status) {
    case "recovered":
      return "emerald";
    case "matched":
    case "in_claim":
      return "gold";
    case "open":
    case "unclaimed":
      return "mint";
    case "closed":
    case "refunded":
    default:
      return "neutral";
  }
}

function formatStatusLabel(status) {
  const normalized = String(status || "").toLowerCase();
  if (normalized === "in_claim") return "In Claim";
  if (normalized === "unclaimed") return "Available";
  if (normalized === "open") return "Open";
  if (normalized === "matched") return "Matched";
  if (normalized === "recovered") return "Returned";
  if (normalized === "closed") return "Closed";
  if (normalized === "refunded") return "Refunded";
  return status || "Open";
}

const STATUS_FILTERS = [
  { id: "", label: "All Status" },
  { id: "active", label: "Open / Available" },
  { id: "in_claim", label: "In Claim" },
  { id: "recovered", label: "Returned" },
  { id: "closed", label: "Closed" }
];

function matchesStatusFilter(status, filterId) {
  const normalized = String(status || "").toLowerCase();
  if (!filterId) {
    return (
      normalized !== "recovered" &&
      normalized !== "handed_over" &&
      normalized !== "claimed" &&
      normalized !== "closed" &&
      normalized !== "refunded"
    );
  }
  if (filterId === "active") return normalized === "open" || normalized === "unclaimed";
  if (filterId === "in_claim") return normalized === "in_claim" || normalized === "matched";
  if (filterId === "recovered") return normalized === "recovered";
  if (filterId === "closed") return normalized === "closed" || normalized === "refunded";
  return normalized === filterId;
}

export default function FeedAndRadar({
  lostPosts = [],
  foundPosts = [],
  loading = false,
  onRefresh,
  onOpenLostModal,
  onOpenFoundModal,
  onStartVerify
}) {
  const toast = useToast();
  const prefersReducedMotion = useReducedMotion();
  const [categoryFilter, setCategoryFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [query, setQuery] = useState("");

  const [offlineReports, setOfflineReports] = useState([]);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine !== false : true
  );
  const [aiMatches, setAiMatches] = useState([]);
  const syncingRef = useRef(false);

  const loadOfflineQueue = useCallback(async () => {
    try {
      const rows = await listOfflineReports();
      setOfflineReports(Array.isArray(rows) ? rows : []);
      return Array.isArray(rows) ? rows : [];
    } catch {
      setOfflineReports([]);
      return [];
    }
  }, []);

  const syncQueuedReports = useCallback(
    async ({ silent = false } = {}) => {
      if (syncingRef.current) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        if (!silent) {
          toast.warning("Still offline", "Reconnect to the network before syncing saved reports.");
        }
        return;
      }

      const queued = await loadOfflineQueue();
      const foundQueued = queued.filter((r) => (r.kind || "found") === "found");
      if (foundQueued.length === 0) return;

      syncingRef.current = true;
      setSyncingOffline(true);
      let syncedCount = 0;
      let failedCount = 0;

      try {
        for (const entry of foundQueued) {
          const payload = entry.payload || {};
          const fd = new FormData();
          const extPhoto =
            payload.exterior_photo instanceof Blob
              ? payload.exterior_photo
              : createOfflineImageBlob(payload.exterior_photo_name || "offline-found-sync.png");
          fd.append("exterior_photo", extPhoto);
          if (payload.interior_photo instanceof Blob) {
            fd.append("interior_photo", payload.interior_photo);
          }
          fd.append("found_location", String(payload.found_location || "Transit Desk").trim());
          fd.append("category", String(payload.category || "other").trim());
          if (payload.venue_id) {
            fd.append("venue_id", String(payload.venue_id));
          }

          try {
            await createFoundPost(fd);
            await removeOfflineReport(entry.id);
            syncedCount += 1;
          } catch {
            failedCount += 1;
          }
        }

        await loadOfflineQueue();
        if (syncedCount > 0) {
          toast.success(
            "Saved reports synced",
            `${syncedCount} offline Found report${syncedCount === 1 ? "" : "s"} uploaded safely.`
          );
          if (onRefresh) {
            await onRefresh();
          }
        } else if (failedCount > 0 && !silent) {
          toast.error("Sync incomplete", `${failedCount} saved report(s) could not be uploaded yet.`);
        }
      } finally {
        syncingRef.current = false;
        setSyncingOffline(false);
      }
    },
    [loadOfflineQueue, onRefresh, toast]
  );

  useEffect(() => {
    loadOfflineQueue();
  }, [loadOfflineQueue, foundPosts.length]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const handleOnline = () => {
      setIsOnline(true);
      syncQueuedReports({ silent: true });
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [syncQueuedReports]);

  // Real-time Firestore cloud sync when Firebase client env keys are configured
  useEffect(() => {
    if (!hasFirebaseConfig() || !onRefresh) return undefined;
    let initialLost = true;
    let initialFound = true;
    const unsubLost = subscribeCollection("lost_posts", () => {
      if (initialLost) {
        initialLost = false;
        return;
      }
      onRefresh();
    });
    const unsubFound = subscribeCollection("found_posts", () => {
      if (initialFound) {
        initialFound = false;
        return;
      }
      onRefresh();
    });
    return () => {
      unsubLost();
      unsubFound();
    };
  }, [onRefresh]);

  // Fetch AI Auto-Match suggestions alongside feed refreshes
  useEffect(() => {
    let active = true;
    getAiMatchCandidates()
      .then((rows) => {
        if (!active) return;
        const list = Array.isArray(rows)
          ? rows.filter((c) => Number(c?.confidence_score || 0) >= 40)
          : [];
        setAiMatches(list.slice(0, 4));
      })
      .catch(() => {
        if (active) setAiMatches([]);
      });
    return () => {
      active = false;
    };
  }, [lostPosts, foundPosts]);

  const enrichedAiMatches = useMemo(() => {
    const openLost = lostPosts.filter((lp) => lp.status === "open");
    return aiMatches.map((cand) => {
      const candCat = String(cand.category || "").toLowerCase();
      const candLoc = String(cand.found_location || "").toLowerCase();
      const exactMatch =
        openLost.find(
          (lp) =>
            String(lp.category || "").toLowerCase() === candCat &&
            candLoc &&
            String(lp.lost_location || "").toLowerCase().includes(candLoc.split(" ")[0] || "")
        ) ||
        openLost.find((lp) => String(lp.category || "").toLowerCase() === candCat) ||
        openLost[0] ||
        null;
      return {
        ...cand,
        matchedLostId: exactMatch?.id || "",
        matchedLostTitle: exactMatch?.title || `${cand.category} report`
      };
    });
  }, [aiMatches, lostPosts]);

  const availableCities = useMemo(() => {
    const cities = new Set();
    for (const item of [...lostPosts, ...foundPosts]) {
      const c = inferCity(item);
      if (c) cities.add(c);
    }
    return Array.from(cities).sort();
  }, [lostPosts, foundPosts]);

  const filteredLost = useMemo(() => {
    const q = query.trim().toLowerCase();
    return lostPosts.filter((p) => {
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (cityFilter && inferCity(p).toLowerCase() !== cityFilter.toLowerCase()) return false;
      if (!matchesStatusFilter(p.status, statusFilter)) return false;
      if (!q) return true;
      return (
        (p.title || "").toLowerCase().includes(q) ||
        (p.lost_location || "").toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q)
      );
    });
  }, [lostPosts, categoryFilter, cityFilter, statusFilter, query]);

  const filteredFound = useMemo(() => {
    const q = query.trim().toLowerCase();
    return foundPosts.filter((p) => {
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (cityFilter && inferCity(p).toLowerCase() !== cityFilter.toLowerCase()) return false;
      if (!matchesStatusFilter(p.status, statusFilter)) return false;
      if (!q) return true;
      return (
        (p.found_location || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q) ||
        (p.venue_id || "").toLowerCase().includes(q)
      );
    });
  }, [foundPosts, categoryFilter, cityFilter, statusFilter, query]);

  const queuedFoundCount = offlineReports.filter((r) => (r.kind || "found") === "found").length;

  return (
    <div className="space-y-6">
      {/* Offline IndexedDB Sync Banner */}
      {queuedFoundCount > 0 && (
        <div
          role="region"
          aria-label="Offline Sync Banner"
          className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-5 py-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-gold)] bg-[var(--bg-surface-1)] text-[var(--accent-gold)]">
              {isOnline ? <UploadCloud className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Saved Offline Reports
                </span>
                <StatusPill tone="gold" size="xs" dot pulse={isOnline}>
                  {queuedFoundCount} Queued
                </StatusPill>
                <StatusPill tone={isOnline ? "emerald" : "danger"} size="xs">
                  {isOnline ? "Online — Ready" : "Offline"}
                </StatusPill>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Reports saved on this device upload automatically when you reconnect, or you can sync them now.
              </p>
            </div>
          </div>

          <GoldButton
            type="button"
            variant="primary"
            size="sm"
            loading={syncingOffline}
            disabled={!isOnline}
            onClick={() => syncQueuedReports({ silent: false })}
            leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
            className="shrink-0"
          >
            {syncingOffline ? "Syncing Reports..." : "Sync Queued Reports"}
          </GoldButton>
        </div>
      )}

      {/* Modern Bento Hero Banner */}
      <GlassCard
        variant="elevated"
        padding="md"
        className="flex flex-col justify-between gap-4 bg-gradient-to-br from-[var(--bg-glass-elevated)] via-[var(--bg-glass-elevated)] to-[var(--accent-primary-soft)] p-5 sm:flex-row sm:items-center sm:p-6"
      >
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-mint)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Zero-Leakage Lost &amp; Found</span>
          </div>
          <h2 className="font-display text-lg font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
            Photos stay frosted until ownership is verified.
          </h2>
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-[var(--text-muted)]">
            <span>• Translucent Mosaic Privacy</span>
            <span>• Protected Meetup Escrow</span>
            <span>• Smart QR Tags</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <GoldButton
            type="button"
            variant="primary"
            size="md"
            onClick={onOpenLostModal}
            leftIcon={<PlusCircle className="h-4 w-4" />}
          >
            Report Lost
          </GoldButton>
          <GoldButton
            type="button"
            variant="emerald"
            size="md"
            onClick={onOpenFoundModal}
            leftIcon={<Camera className="h-4 w-4" />}
          >
            I Found an Item
          </GoldButton>
        </div>
      </GlassCard>

      {/* Filter Toolbar & Pills */}
      <GlassCard variant="default" padding="md" className="space-y-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search station, campus, item..."
                aria-label="Search lost and found items"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] py-2 pl-8 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <Filter className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by category"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              >
                <option value="">All Categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <GoldButton
            type="button"
            variant="ghost"
            size="sm"
            onClick={onRefresh}
            loading={loading}
            leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />}
          >
            Refresh
          </GoldButton>
        </div>

        {/* City & Status Pills */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3">
          {availableCities.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setCityFilter("")}
                className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                  cityFilter === ""
                    ? "bg-[var(--accent-primary)] text-[var(--text-inverse)]"
                    : "border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]"
                }`}
              >
                All Cities
              </button>
              {availableCities.map((city) => (
                <button
                  key={city}
                  type="button"
                  onClick={() => setCityFilter(cityFilter === city ? "" : city)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    cityFilter === city
                      ? "bg-[var(--accent-primary)] text-[var(--text-inverse)]"
                      : "border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]"
                  }`}
                >
                  {city}
                </button>
              ))}
              <span className="mx-1 h-3.5 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
            </>
          )}

          {STATUS_FILTERS.map((sf) => (
            <button
              key={sf.id || "all-status"}
              type="button"
              onClick={() => setStatusFilter(sf.id)}
              className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                statusFilter === sf.id
                  ? "border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]"
                  : "border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {sf.label}
            </button>
          ))}
        </div>
      </GlassCard>

      {/* AI Suggested Matches Strip */}
      {enrichedAiMatches.length > 0 && (
        <GlassCard variant="emerald" padding="md" className="space-y-3 rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent-gold)]" />
              <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                AI Suggested Matches
              </h3>
            </div>
            <StatusPill tone="emerald" size="xs">
              {enrichedAiMatches.length} Possible Match{enrichedAiMatches.length === 1 ? "" : "es"}
            </StatusPill>
          </div>

          <div className="grid min-w-0 gap-3 md:grid-cols-2">
            {enrichedAiMatches.map((match) => (
              <div
                key={match.found_post_id}
                className="flex min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-3.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusPill tone="gold" size="xs">
                      {Math.round(Number(match.confidence_score || 0))}% Match
                    </StatusPill>
                    <StatusPill tone="neutral" size="xs">
                      {match.category}
                    </StatusPill>
                  </div>
                  <div className="break-words text-xs font-semibold text-[var(--text-primary)]">
                    {match.matchedLostTitle} &harr; {match.found_location}
                  </div>
                  {Array.isArray(match.match_reasons) && match.match_reasons.length > 0 && (
                    <div className="break-words text-[11px] text-[var(--text-muted)]">
                      {match.match_reasons.join(" • ")}
                    </div>
                  )}
                </div>

                <GoldButton
                  type="button"
                  variant="emerald"
                  size="sm"
                  onClick={() =>
                    onStartVerify({
                      lostPostId: match.matchedLostId,
                      foundPostId: match.found_post_id
                    })
                  }
                  leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}
                  className="w-full shrink-0 sm:w-auto"
                >
                  Verify Match
                </GoldButton>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* Two-Column Split: Lost Alerts + Found Items */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Lost Alerts */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
              Lost Reports ({filteredLost.length})
            </h3>
            <StatusPill tone="gold" size="xs">
              14-Day Protected Reward
            </StatusPill>
          </div>

          <div className="space-y-3.5">
            {filteredLost.map((item, idx) => (
              <motion.div
                key={item.id}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: prefersReducedMotion ? 0 : 0.22,
                  delay: prefersReducedMotion ? 0 : Math.min(idx * 0.04, 0.2)
                }}
              >
                <GlassCard
                  as="article"
                  variant="default"
                  padding="md"
                  className="rounded-2xl p-5 transition hover:border-[var(--border-gold)]"
                >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusPill tone="neutral" size="xs">
                        {item.category}
                      </StatusPill>
                      <StatusPill tone={statusTone(item.status)} size="xs" dot>
                        {formatStatusLabel(item.status)}
                      </StatusPill>
                      {item.smart_tag_id && (
                        <StatusPill tone="info" size="xs">
                          <span className="font-mono">{item.smart_tag_id}</span>
                        </StatusPill>
                      )}
                    </div>
                    <h4 className="mt-2.5 font-display text-base font-bold text-[var(--text-primary)]">
                      {item.title}
                    </h4>
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="flex items-center justify-end gap-1 text-sm font-bold text-[var(--accent-emerald)] tabular-nums">
                      <Coins className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
                      ₹{Number(item.reward_inr || 0).toLocaleString("en-IN")}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {item.escrow_mode === "web3" ? "Polygon Reward" : "Protected Reward"}
                      {item.escrow_status ? ` • ${item.escrow_status}` : ""}
                    </div>
                  </div>
                </div>

                {item.description && (
                  <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {item.description}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-muted)]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex items-center gap-1.5 text-[var(--text-primary)]">
                      <MapPin className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
                      {item.lost_location}
                    </span>
                    <span>Lost {new Date(item.lost_at).toLocaleString()}</span>
                  </div>

                  <GoldButton
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={
                      item.status === "recovered" ||
                      item.status === "refunded" ||
                      item.status === "closed"
                    }
                    onClick={() => onStartVerify({ lostPostId: item.id })}
                    leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}
                  >
                    Check Match
                  </GoldButton>
                </div>
              </GlassCard>
              </motion.div>
            ))}

            {filteredLost.length === 0 && (
              <GlassCard variant="subtle" padding="md" className="rounded-2xl p-5 text-center text-xs text-[var(--text-muted)]">
                No matching lost reports found.
              </GlassCard>
            )}
          </div>
        </section>

        {/* Found Items */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
              Found Items ({filteredFound.length})
            </h3>
            <StatusPill tone="emerald" size="xs" icon={<Lock className="h-3 w-3" />}>
              Blurred until verified
            </StatusPill>
          </div>

          <div className="space-y-3.5">
            {filteredFound.map((fp, idx) => {
              const isFlagged =
                fp.anti_theft_status === "stolen_ceir" || fp.anti_theft_status === "flagged";
              const isClear = fp.anti_theft_status === "clear";
              const safetyLabel = isFlagged ? "Flagged" : isClear ? "Device Clear" : "Checking";

              return (
                <motion.div
                  key={fp.id}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: prefersReducedMotion ? 0 : 0.22,
                    delay: prefersReducedMotion ? 0 : Math.min(idx * 0.04, 0.2)
                  }}
                >
                  <GlassCard
                    as="article"
                    variant="emerald"
                    padding="none"
                    className="rounded-2xl transition hover:border-[var(--accent-emerald)]"
                  >
                  <div className="grid sm:grid-cols-[164px_1fr]">
                    <div className="relative h-40 overflow-hidden bg-[var(--bg-surface-2)] sm:h-full">
                      <img
                        src={resolveMediaUrl(fp.blurred_exterior_url)}
                        alt={`Blurred ${fp.category} preview`}
                        className="h-full w-full scale-110 object-cover blur-md saturate-125"
                      />
                      <div className="fynder-glass-mosaic pointer-events-none absolute inset-0" />
                      <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-glass-strong)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--text-primary)] backdrop-blur">
                        <EyeOff className="h-3 w-3 text-[var(--accent-emerald)]" />
                        Blurred until verified
                      </div>
                    </div>

                    <div className="flex flex-col justify-between p-5">
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusPill tone="neutral" size="xs">
                              {fp.category}
                            </StatusPill>
                            <StatusPill tone={statusTone(fp.status)} size="xs" dot>
                              {formatStatusLabel(fp.status)}
                            </StatusPill>
                          </div>

                          <StatusPill
                            tone={isFlagged ? "danger" : isClear ? "emerald" : "gold"}
                            size="xs"
                            icon={
                              isFlagged ? (
                                <ShieldAlert className="h-3 w-3" />
                              ) : (
                                <ShieldCheck className="h-3 w-3" />
                              )
                            }
                          >
                            {safetyLabel}
                          </StatusPill>
                        </div>

                        <div className="mt-2.5 flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                          <MapPin className="h-4 w-4 shrink-0 text-[var(--accent-emerald)]" />
                          <span>{fp.found_location}</span>
                        </div>

                        {fp.venue_id && (
                          <div className="mt-1.5 text-xs text-[var(--text-secondary)]">
                            Safe-Drop Desk:{" "}
                            <span className="font-medium text-[var(--text-primary)]">{fp.venue_id}</span>
                          </div>
                        )}
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                          <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
                          Blurred until verified
                        </span>

                        <GoldButton
                          type="button"
                          variant="emerald"
                          size="sm"
                          disabled={fp.status === "recovered"}
                          onClick={() => onStartVerify({ foundPostId: fp.id })}
                        >
                          Claim Item
                        </GoldButton>
                      </div>
                    </div>
                  </div>
                </GlassCard>
                </motion.div>
              );
            })}

            {filteredFound.length === 0 && (
              <GlassCard variant="subtle" padding="md" className="rounded-2xl p-5 text-center text-xs text-[var(--text-muted)]">
                No matching found items.
              </GlassCard>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
