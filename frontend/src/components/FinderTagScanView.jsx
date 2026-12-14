import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Coins,
  LocateFixed,
  MapPin,
  Radio
} from "lucide-react";
import { getPublicSmartTag, scanSmartTag } from "../services/api";
import { GlassCard, GoldButton, StatusPill } from "./ui/index.js";

const QUICK_LOCATIONS = [
  "CMRL Central Gate B",
  "Station Helpdesk",
  "Airport Lost & Found",
  "Campus Security Desk"
];

export default function FinderTagScanView({ tagId, onExit }) {
  const [tagInfo, setTagInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [location, setLocation] = useState("");
  const [sending, setSending] = useState(false);
  const [sentResult, setSentResult] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    getPublicSmartTag(tagId)
      .then((res) => {
        if (!cancelled) setTagInfo(res);
      })
      .catch(() => {
        if (!cancelled) {
          // Graceful fallback so finder can still send a location ping
          setTagInfo({
            tag_id: tagId,
            item_label: "FYNDER Protected Item",
            category: "item",
            status: "active",
            finder_note: null,
            reward_offer: null,
            masked_alert_channel: "Zero-PII Private Relay"
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [tagId]);

  const handleUseGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(5);
        const lng = pos.coords.longitude.toFixed(5);
        setLocation(`GPS (${lat}, ${lng})`);
      },
      () => {
        setError("Location permission denied. Please type a nearby landmark.");
      },
      { timeout: 6000 }
    );
  };

  const handleSendAlert = async (e) => {
    e.preventDefault();
    const loc = location.trim();
    if (loc.length < 2) {
      setError("Please enter where you found the item (e.g. CMRL Gate B).");
      return;
    }
    setError("");
    setSending(true);
    try {
      const res = await scanSmartTag(tagId, { location: loc, notify: true });
      setSentResult(res);
    } catch (err) {
      setError(err?.detail || err?.message || "Could not send private location alert.");
    } finally {
      setSending(false);
    }
  };

  const isLost = tagInfo?.status === "lost" || tagInfo?.status === "lost_alert";

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] px-4 py-8 text-[var(--text-primary)]">
      <div className="mx-auto max-w-lg space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img
              src="/fynder-logo.png"
              alt="FYNDER Logo"
              className="h-7 w-7 object-contain"
            />
            <span className="font-display text-lg font-bold tracking-tight">FYNDER</span>
          </div>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Open FYNDER
          </button>
        </div>

        <GlassCard variant="elevated" padding="lg" className="space-y-4 rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StatusPill tone={isLost ? "gold" : "emerald"} size="xs">
              {isLost ? "Lost Mode Active" : "Protected Smart Tag"}
            </StatusPill>
            <span className="font-mono text-xs font-semibold text-[var(--accent-primary)]">{tagId}</span>
          </div>

          <div>
            <h1 className="font-display text-xl font-bold text-[var(--text-primary)]">
              Found This Item?
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Send a private, zero-PII location alert to the owner. Neither your phone number nor the owner&apos;s
              contact details are ever exposed.
            </p>
          </div>

          {loading ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-4 text-xs text-[var(--text-muted)]">
              Loading tag details...
            </div>
          ) : (
            <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">Item</span>
                <strong className="text-sm text-[var(--text-primary)]">{tagInfo?.item_label}</strong>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">Private Relay</span>
                <code className="font-mono text-[var(--accent-mint)]">
                  {tagInfo?.masked_alert_channel || "Zero-PII Relay"}
                </code>
              </div>
              {tagInfo?.reward_offer > 0 && (
                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
                  <span className="flex items-center gap-1 text-[var(--accent-gold)]">
                    <Coins className="h-3.5 w-3.5" />
                    Owner Reward Offer
                  </span>
                  <strong className="font-mono text-sm text-[var(--accent-gold)]">
                    ₹{Number(tagInfo.reward_offer).toLocaleString("en-IN")}
                  </strong>
                </div>
              )}
              {tagInfo?.finder_note && (
                <div className="rounded-lg border border-[var(--border-gold)]/40 bg-[var(--bg-surface-1)] p-2.5 text-xs text-[var(--text-primary)]">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-gold)]">
                    Owner Note
                  </span>
                  {tagInfo.finder_note}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {sentResult ? (
            <div className="space-y-3 rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] p-4 text-xs">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--accent-mint)]">
                <CheckCircle2 className="h-5 w-5" />
                Private Location Alert Sent!
              </div>
              <p className="text-[var(--text-secondary)]">
                The owner of <strong>{sentResult.item_label || tagInfo?.item_label}</strong> has been notified at{" "}
                <strong>{sentResult.last_scan_location}</strong>. Thank you for being a Good Samaritan!
              </p>
              <GoldButton type="button" variant="primary" size="sm" onClick={onExit}>
                Open FYNDER
              </GoldButton>
            </div>
          ) : (
            <form onSubmit={handleSendAlert} className="space-y-3">
              <label className="block space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
                    <MapPin className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
                    Where did you find it? *
                  </span>
                  <button
                    type="button"
                    onClick={handleUseGps}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    <LocateFixed className="h-3 w-3" />
                    Use My GPS
                  </button>
                </div>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={160}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. CMRL Central Gate B / Helpdesk"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-emerald)] focus:outline-none"
                />
              </label>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_LOCATIONS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setLocation(preset)}
                    className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition hover:border-[var(--accent-emerald)] hover:text-[var(--text-primary)]"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <GoldButton
                type="submit"
                variant="emerald"
                size="md"
                loading={sending}
                leftIcon={<Radio className="h-4 w-4" />}
                className="w-full justify-center"
              >
                {sending ? "Sending Private Alert..." : "1-Tap Send Private Location Alert"}
              </GoldButton>
            </form>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
