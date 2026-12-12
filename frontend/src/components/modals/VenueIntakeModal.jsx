import { useEffect, useState } from "react";
import { AlertTriangle, Building2, Camera, CheckCircle2, ShieldAlert, ShieldCheck } from "lucide-react";
import ModalShell from "./ModalShell";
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
      title="15-Second Transit / Campus Counter Intake"
      subtitle="Rapid 1-photo staff intake: blurs PII in RAM, invalidates public & analytics caches, and queues anti-theft scan."
      badge={
        <span className="rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
          Multi-Tenant RBAC
        </span>
      }
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        {(!roleAllowed || !tenantMatches) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <strong>RBAC / Tenant Guard:</strong> Active persona is{" "}
                <code className="rounded bg-slate-900 px-1 text-amber-300">{auth?.user?.role}</code>
                {auth?.user?.venue_id ? ` (${auth.user.venue_id})` : ""}. Submitting without matching{" "}
                <code>venue_staff</code> or <code>admin</code> returns HTTP 403.
              </div>
            </div>
            <button
              type="button"
              onClick={handleQuickStaffAuth}
              disabled={authBusy}
              className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              {authBusy ? "Authenticating..." : "Switch to Venue Staff JWT"}
            </button>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {result ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs text-emerald-100">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                <CheckCircle2 className="h-5 w-5" />
                Counter Intake Logged ({result.intake_id})
              </div>
              <p className="mt-1 text-slate-300">
                Found item <span className="font-mono text-white">{result.found_post?.id}</span> queued for
                anti-theft check ({result.found_post?.anti_theft_job_id}).
              </p>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
              <img
                src={resolveMediaUrl(result.found_post?.blurred_exterior_url)}
                alt="Blurred counter intake item"
                className="h-44 w-full object-cover"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                <span>
                  Bay: <strong className="text-white">{result.station_bay}</strong>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    result.anti_theft_flagged
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-emerald-500/20 text-emerald-300"
                  }`}
                >
                  {result.anti_theft_flagged ? "Anti-Theft Flagged!" : "Anti-Theft Queued"}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResult(null)}
                className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs text-slate-200 hover:bg-slate-800"
              >
                Next Item
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <label className="block space-y-1">
              <span className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                <Building2 className="h-3.5 w-3.5 text-cyan-400" />
                Transit / Campus Venue *
              </span>
              <select
                value={venueId}
                onChange={(e) => setVenueId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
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
                <span className="text-xs font-medium text-slate-300">Station / Counter Bay *</span>
                <input
                  type="text"
                  required
                  value={stationBay}
                  onChange={(e) => setStationBay(e.target.value)}
                  placeholder="Gate B Lost & Found Counter"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-300">Category</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-indigo-400/50 bg-slate-950/70 p-5 text-center transition hover:border-indigo-400 hover:bg-slate-900">
              <Camera className="mb-1.5 h-7 w-7 text-indigo-400" />
              <span className="text-xs font-semibold text-white">Capture / Select 1 Item Photo *</span>
              <span className="mt-0.5 text-[11px] text-slate-400">
                {photo ? photo.name : "RAM PII-blur & EXIF capture happen automatically"}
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

            <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-3">
              <span className="flex items-center gap-1 text-[11px] text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Include &ldquo;tamper&rdquo; in bay name to test fraud alert
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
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
