import { useEffect, useState } from "react";
import { AlertTriangle, Building2, Camera, CheckCircle2, ShieldAlert, ShieldCheck } from "lucide-react";
import ModalShell from "./ModalShell";
import { StatusPill } from "../ui/index.js";
import { CATEGORIES, VENUES, resolveMediaUrl, switchPersona, venueIntake } from "../../services/api";

const STAFF_PRESET_FOR_VENUE = {
  "venue-cmrl-central": "staff_cmrl",
  "venue-mas-railway": "staff_mas",
  "venue-iitm-campus": "staff_iitm",
  "venue-express-ave": "staff_express"
};

export default function VenueIntakeModal({
  open,
  onClose,
  auth,
  initialVenueId = "venue-cmrl-central",
  onIntakeComplete
}) {
  const [venueId, setVenueId] = useState(initialVenueId);
  const [stationBay, setStationBay] = useState("Concourse Helpdesk Bay 2");
  const [category, setCategory] = useState("bag");
  const [photo, setPhoto] = useState(null);

  const [submitting, setSubmitting] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!open) return;
    setVenueId(initialVenueId || "venue-cmrl-central");
    setError("");
    setResult(null);
  }, [open, initialVenueId]);

  const roleAllowed = auth?.user?.role === "venue_staff" || auth?.user?.role === "admin";
  const tenantMatches =
    auth?.user?.role === "admin" || !auth?.user?.venue_id || auth?.user?.venue_id === venueId;

  const handleQuickStaffAuth = async () => {
    setError("");
    setAuthBusy(true);
    try {
      const presetKey = STAFF_PRESET_FOR_VENUE[venueId] || "admin_fynder";
      await switchPersona(presetKey);
    } catch (err) {
      setError(err?.detail || err?.message || "Failed to authenticate staff token.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!photo) {
      setError("1 photo is required for 15-second counter intake.");
      return;
    }

    const fd = new FormData();
    fd.append("venue_id", venueId);
    fd.append("station_bay", stationBay.trim());
    fd.append("category", category);
    fd.append("exterior_photo", photo);

    setSubmitting(true);
    try {
      const res = await venueIntake(fd);
      setResult(res);
      setPhoto(null);
      if (onIntakeComplete) onIntakeComplete(res);
    } catch (err) {
      setError(err?.detail || err?.message || "Venue intake failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Quick Counter Intake (15s)"
      subtitle="1-photo staff intake: automatically blurs faces and sensitive details before public listing."
      badge={
        <StatusPill tone="info" size="xs">
          Staff Desk
        </StatusPill>
      }
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        {(!roleAllowed || !tenantMatches) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] p-3 text-xs text-[var(--text-primary)]">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-gold)]" />
              <div>
                <strong>Staff Access Required:</strong> Active role is{" "}
                <code className="rounded bg-[var(--bg-surface-1)] px-1 font-mono text-[var(--accent-gold)]">
                  {auth?.user?.role}
                </code>
                {auth?.user?.venue_id ? ` (${auth.user.venue_id})` : ""}. Switch to Venue Staff for this hub to
                log counter items.
              </div>
            </div>
            <button
              type="button"
              onClick={handleQuickStaffAuth}
              disabled={authBusy}
              className="rounded-xl bg-[var(--accent-gold)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-gold-hover)] disabled:opacity-50"
            >
              {authBusy ? "Switching..." : "Switch to Venue Staff"}
            </button>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        {result ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] p-3.5 text-xs text-[var(--text-primary)]">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--accent-mint)]">
                <CheckCircle2 className="h-5 w-5" />
                Counter Intake Logged ({result.intake_id})
              </div>
              <p className="mt-1 text-[var(--text-secondary)]">
                Found item <span className="font-mono font-semibold text-[var(--text-primary)]">{result.found_post?.id}</span>{" "}
                queued for safety review ({result.found_post?.anti_theft_job_id}).
              </p>
            </div>

            <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
              <div className="relative overflow-hidden">
                <img
                  src={resolveMediaUrl(result.found_post?.blurred_exterior_url)}
                  alt="Blurred counter intake item"
                  className="h-44 w-full scale-105 object-cover blur-[3px] saturate-125"
                />
                <div className="fynder-glass-mosaic pointer-events-none absolute inset-0" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                <span className="text-[var(--text-secondary)]">
                  Bay: <strong className="text-[var(--text-primary)]">{result.station_bay}</strong>
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    result.anti_theft_flagged
                      ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                      : "bg-[var(--accent-emerald-soft)] text-[var(--accent-mint)]"
                  }`}
                >
                  {result.anti_theft_flagged ? "Flagged for Review" : "Safety Check Queued"}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResult(null)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)]"
              >
                Next Item
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--text-inverse)] hover:bg-[var(--accent-primary-hover)]"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <label className="block space-y-1">
              <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <Building2 className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                Transit / Campus Venue *
              </span>
              <select
                value={venueId}
                onChange={(e) => setVenueId(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              >
                {VENUES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.type})
                  </option>
                ))}
              </select>
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Station / Counter Bay *</span>
                <input
                  type="text"
                  required
                  value={stationBay}
                  onChange={(e) => setStationBay(e.target.value)}
                  placeholder="Gate B Lost & Found Counter"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--accent-primary)]/40 bg-[var(--bg-surface-2)]/70 p-5 text-center transition hover:border-[var(--accent-primary)] hover:bg-[var(--bg-surface-2)]">
              <Camera className="mb-1.5 h-7 w-7 text-[var(--accent-primary)]" />
              <span className="text-xs font-semibold text-[var(--text-primary)]">Capture / Select 1 Item Photo *</span>
              <span className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                {photo ? photo.name : "Photo is automatically blurred before public listing"}
              </span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                required
                onChange={(e) => setPhoto(e.target.files?.[0] || null)}
                className="sr-only"
              />
            </label>

            <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
              <span className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
                Include &ldquo;tamper&rdquo; in bay name to test review flag
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3.5 py-2 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--text-inverse)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
                >
                  {submitting ? "Logging Intake..." : "Log 15s Intake"}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </ModalShell>
  );
}
