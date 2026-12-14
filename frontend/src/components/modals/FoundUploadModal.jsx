import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  EyeOff,
  FileDown,
  Lock,
  ShieldAlert,
  Sparkles,
  WifiOff
} from "lucide-react";
import ModalShell from "./ModalShell";
import GoogleMapLocationPicker from "../maps/GoogleMapLocationPicker";
import { StatusPill } from "../ui/index.js";
import {
  CATEGORIES,
  createFoundPost,
  getAsyncJob,
  getCustodyReceiptUrl,
  resolveMediaUrl
} from "../../services/api";
import { enqueueOfflineReport } from "../../services/offlineQueue";

export default function FoundUploadModal({ open, onClose, onCreated }) {
  const [exteriorPhoto, setExteriorPhoto] = useState(null);
  const [interiorPhoto, setInteriorPhoto] = useState(null);
  const [foundLocation, setFoundLocation] = useState("");
  const [category, setCategory] = useState("bag");
  const [customItemName, setCustomItemName] = useState("");
  const [finderPhone, setFinderPhone] = useState("");
  const [venueId, setVenueId] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [createdResult, setCreatedResult] = useState(null);
  const [jobStatus, setJobStatus] = useState(null);
  const [offlineSaved, setOfflineSaved] = useState(null);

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
    setCustomItemName("");
    setFinderPhone("");
    setVenueId("");
    setError("");
    setCreatedResult(null);
    setJobStatus(null);
    setOfflineSaved(null);
    onClose();
  };

  const saveReportOffline = async () => {
    const entry = await enqueueOfflineReport({
      kind: "found",
      payload: {
        found_location: foundLocation.trim(),
        category,
        venue_id: venueId || null,
        exterior_photo_name: exteriorPhoto?.name || null,
        interior_photo_name: interiorPhoto?.name || null
      }
    });
    setOfflineSaved(entry);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!exteriorPhoto) {
      setError("An exterior photo is required so we can create a blurred preview.");
      return;
    }
    if (foundLocation.trim().length < 2) {
      setError("Found location must be at least 2 characters.");
      return;
    }
    if (category === "other" && customItemName.trim().length < 2) {
      setError("Please specify the item name.");
      return;
    }

    // Strict privacy payload: ONLY photo(s) + found_location + category (+ optional venue_id).
    // No description text, no finder questions.
    const fd = new FormData();
    fd.append("exterior_photo", exteriorPhoto);
    if (interiorPhoto) {
      fd.append("interior_photo", interiorPhoto);
    }
    const locationWithItem =
      category === "other" && customItemName.trim()
        ? `${customItemName.trim()} — ${foundLocation.trim()}`
        : foundLocation.trim();
    fd.append("found_location", locationWithItem);
    fd.append("category", category);
    if (venueId) {
      fd.append("venue_id", venueId);
    }

    setSubmitting(true);
    try {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        await saveReportOffline();
        return;
      }
      const res = await createFoundPost(fd);
      if (finderPhone.trim() && res?.id && typeof window !== "undefined") {
        try {
          window.localStorage.setItem(`fynder_finder_phone_${res.id}`, finderPhone.trim());
        } catch {
          // ignore storage quota errors
        }
      }
      setCreatedResult(res);
      setJobStatus({ status: "queued", job_id: res.anti_theft_job_id });
      if (onCreated) onCreated(res);
    } catch (err) {
      const isOfflineNetworkError =
        (typeof navigator !== "undefined" && navigator.onLine === false) ||
        err?.status === 0 ||
        err?.errorCode === "network_error";
      if (isOfflineNetworkError) {
        await saveReportOffline();
      } else {
        setError(err?.detail || err?.message || "Failed to upload found item.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={handleResetAndClose}
      title="I Found an Item"
      subtitle="Upload a photo, location, and category. Photos stay blurred until ownership is verified."
      badge={
        <StatusPill tone="emerald" size="xs">
          Blurred until verified
        </StatusPill>
      }
      maxWidth="max-w-xl"
    >
      {offlineSaved ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--accent-gold)]">
              <WifiOff className="h-5 w-5" />
              Saved offline — will sync when online
            </div>
            <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
              Your protected found report is saved safely in local storage. Reconnect to the network to upload it
              and create the blurred preview.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-3 text-xs">
              <div>
                <div className="text-[var(--text-muted)]">Queue ID</div>
                <div className="font-mono text-[var(--accent-gold)]">{offlineSaved.id}</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Location</div>
                <div className="text-[var(--text-primary)]">{offlineSaved.payload?.found_location || foundLocation}</div>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setOfflineSaved(null);
                setExteriorPhoto(null);
                setInteriorPhoto(null);
                setFoundLocation("");
              }}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)]"
            >
              Queue Another
            </button>
            <button
              type="button"
              onClick={handleResetAndClose}
              className="rounded-xl bg-[var(--accent-gold)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-gold-hover)]"
            >
              Done
            </button>
          </div>
        </div>
      ) : createdResult ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--accent-mint)]">
              <CheckCircle2 className="h-5 w-5" />
              Found Item Posted — Photo Blurred
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              The unblurred photo &amp; exact timestamp are stored privately and{" "}
              <strong className="text-[var(--text-primary)]">never shown</strong> on the public feed.
            </p>
          </div>

          <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
            <div className="relative overflow-hidden">
              <img
                src={resolveMediaUrl(createdResult.blurred_exterior_url)}
                alt="Blurred found item preview"
                className="h-52 w-full scale-110 object-cover blur-md saturate-125"
              />
              <div className="fynder-glass-mosaic pointer-events-none absolute inset-0" />
              <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-1)]/90 px-2.5 py-1 text-[11px] font-medium text-[var(--accent-primary)] backdrop-blur">
                <EyeOff className="h-3.5 w-3.5" />
                Blurred until verified
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 p-4 text-xs">
              <div>
                <div className="text-[var(--text-muted)]">Found ID</div>
                <div className="font-mono text-[var(--text-primary)]">{createdResult.id}</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Location</div>
                <div className="text-[var(--text-primary)]">{createdResult.found_location}</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Photo Timestamp Check</div>
                <div className="font-medium text-[var(--accent-mint)]">
                  {createdResult.exif_temporal_recorded ? "Recorded Privately (Hidden)" : "Pending"}
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Safety Review</div>
                <div className="font-mono text-[var(--accent-gold)]">
                  {jobStatus?.status || createdResult.anti_theft_status}
                  {jobStatus?.result?.anti_theft_status ? ` (${jobStatus.result.anti_theft_status})` : ""}
                </div>
              </div>
            </div>
          </div>

          {/* Good-Samaritan Custody Receipt */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] p-3.5 text-xs">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-semibold text-[var(--accent-mint)]">Finder Handover Receipt</div>
              {(createdResult.custody_receipt_hash || createdResult.receipt_hash) && (
                <div className="truncate font-mono text-[11px] text-[var(--text-secondary)]">
                  Code: {createdResult.custody_receipt_hash || createdResult.receipt_hash}
                </div>
              )}
              <div className="text-[11px] text-[var(--text-secondary)]">
                Download your private proof of drop-off for Safe-Drop counter handover.
              </div>
            </div>
            <a
              href={getCustodyReceiptUrl(createdResult.id)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-emerald)] bg-[var(--bg-surface-1)] px-3 py-2 text-xs font-semibold text-[var(--accent-mint)] transition hover:bg-[var(--bg-surface-2)]"
            >
              <FileDown className="h-3.5 w-3.5" />
              Download Custody Receipt PDF
            </a>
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
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)]"
            >
              Upload Another
            </button>
            <button
              type="button"
              onClick={handleResetAndClose}
              className="rounded-xl bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--text-inverse)] hover:bg-[var(--accent-primary-hover)]"
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/80 p-3 text-xs text-[var(--text-secondary)]">
            <div className="flex items-start gap-2">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-emerald)]" />
              <div>
                <strong className="text-[var(--text-primary)]">Protected Photo Privacy:</strong> Photos are
                automatically blurred before appearing on the feed, and exact timestamps stay hidden so only the
                true owner can prove what&apos;s inside.
              </div>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--accent-emerald)]/50 bg-[var(--bg-surface-2)]/60 p-4 text-center transition hover:border-[var(--accent-emerald)] hover:bg-[var(--bg-surface-2)]">
              <Camera className="mb-1.5 h-6 w-6 text-[var(--accent-emerald)]" />
              <span className="text-xs font-semibold text-[var(--text-primary)]">Outside Photo *</span>
              <span className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                {exteriorPhoto ? exteriorPhoto.name : "Automatically blurred before listing"}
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

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-4 text-center transition hover:border-[var(--accent-gold)] hover:bg-[var(--bg-surface-2)]">
              <Sparkles className="mb-1.5 h-6 w-6 text-[var(--accent-gold)]" />
              <span className="text-xs font-semibold text-[var(--text-primary)]">Inside Photo (Optional Private)</span>
              <span className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                {interiorPhoto ? interiorPhoto.name : "Private verification check only (never shown)"}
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

          <GoogleMapLocationPicker
            label="Found Location * (Google Maps)"
            value={foundLocation}
            onChange={(val) => setFoundLocation(val)}
            placeholder="Search or pin where you found the item"
            required
            height="190px"
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Category *</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Your Mobile Number (Optional)</span>
              <input
                type="tel"
                value={finderPhone}
                onChange={(e) => setFinderPhone(e.target.value)}
                placeholder="Shared only after ownership is verified"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </label>
          </div>

          {category === "other" && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Specify Item Name *</span>
              <input
                type="text"
                value={customItemName}
                onChange={(e) => setCustomItemName(e.target.value)}
                placeholder="e.g. Blue Umbrella, Earbuds Case, Watch..."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                required
              />
            </label>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
            <span className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <ShieldAlert className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
              Photo timestamp is saved privately for verification
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleResetAndClose}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[var(--accent-emerald)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-105 disabled:opacity-50"
              >
                {submitting ? "Protecting photo..." : "Post Found Item"}
              </button>
            </div>
          </div>
        </form>
      )}
    </ModalShell>
  );
}
