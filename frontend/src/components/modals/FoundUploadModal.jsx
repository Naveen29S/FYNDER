import { useEffect, useState } from "react";
import { AlertTriangle, Camera, CheckCircle2, EyeOff, Lock, ShieldAlert, Sparkles } from "lucide-react";
import ModalShell from "./ModalShell";
import { CATEGORIES, VENUES, createFoundPost, getAsyncJob, resolveMediaUrl } from "../../services/api";

export default function FoundUploadModal({ open, onClose, onCreated }) {
  const [exteriorPhoto, setExteriorPhoto] = useState(null);
  const [interiorPhoto, setInteriorPhoto] = useState(null);
  const [foundLocation, setFoundLocation] = useState("");
  const [category, setCategory] = useState("bag");
  const [venueId, setVenueId] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [createdResult, setCreatedResult] = useState(null);
  const [jobStatus, setJobStatus] = useState(null);

  useEffect(() => {
    if (!open) {
      setError("");
    }
  }, [open]);

  useEffect(() => {
    if (!createdResult?.anti_theft_job_id) return undefined;
    let cancelled = false;
    let attempts = 0;

    const poll = async () => {
      try {
        const job = await getAsyncJob(createdResult.anti_theft_job_id);
        if (cancelled) return;
        setJobStatus(job);
        if (job.status === "completed" || job.status === "dead_letter" || attempts >= 8) {
          return;
        }
      } catch {
        return;
      }
      attempts += 1;
      setTimeout(poll, 450);
    };

    const timer = setTimeout(poll, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [createdResult]);

  const handleResetAndClose = () => {
    setExteriorPhoto(null);
    setInteriorPhoto(null);
    setFoundLocation("");
    setVenueId("");
    setError("");
    setCreatedResult(null);
    setJobStatus(null);
    onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!exteriorPhoto) {
      setError("Exterior photo is required so RAM-only PII blur can generate a safe public preview.");
      return;
    }
    if (foundLocation.trim().length < 2) {
      setError("Found location must be at least 2 characters.");
      return;
    }

    // Strict Zero-Leakage payload: ONLY photo(s) + found_location + category (+ optional venue_id).
    // ZERO description text, ZERO finder questions.
    const fd = new FormData();
    fd.append("exterior_photo", exteriorPhoto);
    if (interiorPhoto) {
      fd.append("interior_photo", interiorPhoto);
    }
    fd.append("found_location", foundLocation.trim());
    fd.append("category", category);
    if (venueId) {
      fd.append("venue_id", venueId);
    }

    setSubmitting(true);
    try {
      const res = await createFoundPost(fd);
      setCreatedResult(res);
      setJobStatus({ status: "queued", job_id: res.anti_theft_job_id });
      if (onCreated) onCreated(res);
    } catch (err) {
      setError(err?.detail || err?.message || "Failed to upload found item.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={handleResetAndClose}
      title="Report Found Item (Zero-Leakage Upload)"
      subtitle="Upload ONLY photo(s) + found location + category. No finder text descriptions or questions allowed."
      badge={
        <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          Zero-Leakage Guard
        </span>
      }
      maxWidth="max-w-xl"
    >
      {createdResult ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <CheckCircle2 className="h-5 w-5" />
              Found Item Published with RAM-Only PII Blur
            </div>
            <p className="mt-1 text-xs text-slate-300">
              Raw unblurred image &amp; EXIF timestamp are locked in private server storage and{" "}
              <strong className="text-white">never exposed</strong> on the public feed.
            </p>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
            <div className="relative">
              <img
                src={resolveMediaUrl(createdResult.blurred_exterior_url)}
                alt="RAM-blurred found preview"
                className="h-52 w-full object-cover"
              />
              <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-slate-950/85 px-2.5 py-1 text-[11px] font-medium text-cyan-300 backdrop-blur">
                <EyeOff className="h-3.5 w-3.5" />
                RAM PII Blur Active
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 p-4 text-xs">
              <div>
                <div className="text-slate-400">Found ID</div>
                <div className="font-mono text-white">{createdResult.id}</div>
              </div>
              <div>
                <div className="text-slate-400">Location</div>
                <div className="text-white">{createdResult.found_location}</div>
              </div>
              <div>
                <div className="text-slate-400">Temporal EXIF Gate</div>
                <div className="text-emerald-300">
                  {createdResult.exif_temporal_recorded ? "Recorded Privately (Hidden)" : "Pending"}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Anti-Theft Queue Job</div>
                <div className="font-mono text-amber-300">
                  {jobStatus?.status || createdResult.anti_theft_status}
                  {jobStatus?.result?.anti_theft_status ? ` (${jobStatus.result.anti_theft_status})` : ""}
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCreatedResult(null);
                setExteriorPhoto(null);
                setInteriorPhoto(null);
                setFoundLocation("");
              }}
              className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              Upload Another
            </button>
            <button
              type="button"
              onClick={handleResetAndClose}
              className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-3 text-xs text-cyan-200">
            <div className="flex items-start gap-2">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
              <div>
                <strong>Strict Zero-Leakage Protocol:</strong> Public cards never expose{" "}
                <code className="rounded bg-slate-900 px-1 text-cyan-300">found_at</code> or unblurred photos. Text
                descriptions and finder-to-owner questions are intentionally disabled to prevent social-engineering
                leaks.
              </div>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-cyan-500/50 bg-slate-950/70 p-4 text-center transition hover:border-cyan-400 hover:bg-slate-900">
              <Camera className="mb-1.5 h-6 w-6 text-cyan-400" />
              <span className="text-xs font-semibold text-white">Exterior Photo *</span>
              <span className="mt-0.5 text-[11px] text-slate-400">
                {exteriorPhoto ? exteriorPhoto.name : "Auto-blurred in RAM before listing"}
              </span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                required
                onChange={(e) => setExteriorPhoto(e.target.files?.[0] || null)}
                className="sr-only"
              />
            </label>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-slate-700 bg-slate-950/70 p-4 text-center transition hover:border-amber-400 hover:bg-slate-900">
              <Sparkles className="mb-1.5 h-6 w-6 text-amber-400" />
              <span className="text-xs font-semibold text-white">Interior Photo (Optional Private)</span>
              <span className="mt-0.5 text-[11px] text-slate-400">
                {interiorPhoto ? interiorPhoto.name : "Private AI vision match only (never shown)"}
              </span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => setInteriorPhoto(e.target.files?.[0] || null)}
                className="sr-only"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">Found Location *</span>
            <input
              type="text"
              required
              minLength={2}
              maxLength={200}
              value={foundLocation}
              onChange={(e) => setFoundLocation(e.target.value)}
              placeholder="e.g. CMRL Central Gate B / IITM Himalaya Mess Bench"
              className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Category *</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">Transit / Campus Venue (Optional)</span>
              <select
                value={venueId}
                onChange={(e) => setVenueId(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
              >
                <option value="">Independent Citizen Find</option>
                {VENUES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-3">
            <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
              EXIF DateTimeOriginal captured privately for temporal gate
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleResetAndClose}
                className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {submitting ? "Blurring in RAM..." : "Submit Zero-Leakage Found Post"}
              </button>
            </div>
          </div>
        </form>
      )}
    </ModalShell>
  );
}
