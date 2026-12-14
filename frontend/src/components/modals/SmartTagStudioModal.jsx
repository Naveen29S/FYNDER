import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Printer,
  QrCode,
  Radio,
  ShieldCheck,
  Sparkles,
  Tag
} from "lucide-react";
import ModalShell from "./ModalShell";
import { GoldButton, StatusPill, useToast } from "../ui/index.js";
import { downloadSmartTagPng } from "../SmartTagStudio.jsx";
import {
  CATEGORIES,
  createSmartTag,
  scanSmartTag,
  updateSmartTag
} from "../../services/api";
import { BackendQrSvg } from "../../utils/qrMatrix";

const STYLE_PRESETS = [
  { id: "keychain", label: "Keychain", caption: "Keys & Everyday Carry", defaultCategory: "keys" },
  { id: "luggage", label: "Luggage", caption: "Bag & Transit Tag", defaultCategory: "bag" },
  { id: "sticker", label: "Sticker", caption: "Laptop / Phone Decal", defaultCategory: "laptop" }
];

export default function SmartTagStudioModal({
  open,
  onClose,
  auth,
  initialMode = "create",
  selectedTag = null,
  tags = [],
  onTagCreated,
  onTagScanned
}) {
  const toast = useToast();
  const [mode, setMode] = useState(initialMode); // "create" | "scan"
  const [stylePreset, setStylePreset] = useState("keychain");
  const [itemLabel, setItemLabel] = useState("");
  const [category, setCategory] = useState("bag");
  const [customTagId, setCustomTagId] = useState("");

  const [scanTagId, setScanTagId] = useState("");
  const [scanLocation, setScanLocation] = useState("CMRL Central Gate B");

  const [createdTag, setCreatedTag] = useState(null);
  const [scanResult, setScanResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [presetSaving, setPresetSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setMode(initialMode);
    setScanResult(null);
    if (selectedTag) {
      setCreatedTag(selectedTag);
      setScanTagId(selectedTag.tag_id);
      if (selectedTag.style_preset && STYLE_PRESETS.some((p) => p.id === selectedTag.style_preset)) {
        setStylePreset(selectedTag.style_preset);
      }
    } else {
      setCreatedTag(null);
      setScanTagId(tags[0]?.tag_id || "");
    }
  }, [open, initialMode, selectedTag, tags]);

  const handleSelectPreset = async (preset) => {
    setStylePreset(preset.id);
    if (!createdTag) {
      setCategory(preset.defaultCategory);
      return;
    }
    setPresetSaving(true);
    try {
      const updated = await updateSmartTag(createdTag.tag_id, { style_preset: preset.id });
      setCreatedTag((prev) => ({ ...prev, ...updated, style_preset: preset.id }));
      toast.success("Preset Updated", `${createdTag.tag_id} set to ${preset.label} format.`);
      if (onTagCreated) onTagCreated(updated);
    } catch {
      // Keep local preview preset even if backend update fails
    } finally {
      setPresetSaving(false);
    }
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setError("");
    if (itemLabel.trim().length < 2) {
      setError("Item label must be at least 2 characters.");
      return;
    }
    setLoading(true);
    try {
      const payload = {
        owner_id: auth?.user?.id || "usr-citizen-ananya",
        item_label: itemLabel.trim(),
        category
      };
      if (customTagId.trim()) {
        payload.tag_id = customTagId.trim().toUpperCase();
      }
      let tag = await createSmartTag(payload);
      try {
        const patched = await updateSmartTag(tag.tag_id, { style_preset: stylePreset });
        tag = { ...tag, ...patched, style_preset: stylePreset };
      } catch {
        tag = { ...tag, style_preset: stylePreset };
      }
      setCreatedTag(tag);
      setScanTagId(tag.tag_id);
      setItemLabel("");
      setCustomTagId("");
      toast.success("Smart QR Tag Created", `${tag.tag_id} (${stylePreset}) ready to print.`);
      if (onTagCreated) onTagCreated(tag);
    } catch (err) {
      setError(err?.detail || err?.message || "Failed to generate FYNDER Smart QR tag.");
    } finally {
      setLoading(false);
    }
  };

  const handleSimulateScan = async (e) => {
    e.preventDefault();
    if (!scanTagId.trim()) {
      setError("Enter or select a Smart QR Tag ID.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const res = await scanSmartTag(scanTagId.trim(), {
        location: scanLocation.trim() || "Transit Corridor Scan",
        notify: true
      });
      setScanResult(res);
      toast.info("Finder Alert Sent", `${res.tag_id} scanned at ${res.last_scan_location}.`);
      if (onTagScanned) onTagScanned(res);
    } catch (err) {
      setError(err?.detail || err?.message || "Smart tag scan failed.");
    } finally {
      setLoading(false);
    }
  };

  const activePresetMeta = STYLE_PRESETS.find((p) => p.id === stylePreset) || STYLE_PRESETS[0];

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="FYNDER Smart QR Tag Studio"
      subtitle="Create printable QR tags (Keychain, Luggage, or Sticker) so anyone who finds your item can alert you privately."
      badge={
        <StatusPill tone="emerald" size="xs" icon={ShieldCheck}>
          Private QR Tag
        </StatusPill>
      }
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMode("create")}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              mode === "create"
                ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <QrCode className="h-3.5 w-3.5" />
            Generate Printable Tag
          </button>
          <button
            type="button"
            onClick={() => setMode("scan")}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              mode === "scan"
                ? "border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            Test Tag Scan Alert
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        {mode === "create" ? (
          <div className="space-y-4">
            {/* Preset Selector: keychain | luggage | sticker */}
            <div className="space-y-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
                  Tag Format Preset
                </span>
                <span className="text-[10px] font-medium uppercase text-[var(--text-muted)]">
                  {presetSaving ? "Saving preset..." : activePresetMeta.label}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {STYLE_PRESETS.map((preset) => {
                  const active = stylePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset)}
                      className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition ${
                        active
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] shadow-sm"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface-1)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]/40 hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-xs font-semibold">
                        <Tag className="h-3 w-3" />
                        {preset.label}
                      </span>
                      <span className="mt-0.5 text-[10px] opacity-80">{preset.caption}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={handleCreate}
              className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-4"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">Item Label *</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={160}
                    value={itemLabel}
                    onChange={(e) => setItemLabel(e.target.value)}
                    placeholder="e.g. Sony WH-1000XM5 Case / College ID Holder"
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">Category</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">Custom Tag ID (Optional)</span>
                  <input
                    type="text"
                    value={customTagId}
                    onChange={(e) => setCustomTagId(e.target.value.toUpperCase())}
                    placeholder="Auto-generated if blank"
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex justify-end">
                <GoldButton type="submit" variant="primary" size="sm" loading={loading}>
                  {loading ? "Generating QR..." : "Generate Smart QR Tag"}
                </GoldButton>
              </div>
            </form>

            {createdTag && (
              <div className="space-y-3 rounded-2xl border border-[var(--border-emerald)] bg-[var(--bg-surface-2)]/70 p-4">
                {/* Printable Card Preview */}
                <div className="flex flex-col items-center gap-4 rounded-xl border border-[var(--border-gold)]/50 bg-[#050E0C] p-4 text-white sm:flex-row">
                  <div className="shrink-0 rounded-xl bg-white p-2 shadow-sm">
                    <BackendQrSvg
                      svgMarkup={createdTag.qr_svg}
                      fallbackValue={createdTag.tag_id}
                      size={136}
                    />
                  </div>
                  <div className="flex-1 space-y-1.5 text-center text-xs sm:text-left">
                    <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#E2B45C]">
                        FYNDER • {activePresetMeta.label}
                      </span>
                      <StatusPill tone="emerald" size="xs">
                        Scan if found • Private &amp; Rewarded
                      </StatusPill>
                    </div>
                    <div className="font-display text-base font-bold text-white">
                      {createdTag.item_label}
                    </div>
                    <div className="font-mono text-xs font-semibold text-emerald-300">
                      {createdTag.tag_id}
                    </div>
                    <div className="text-[11px] text-slate-300">
                      Private Relay:{" "}
                      <code className="font-mono text-emerald-300">{createdTag.masked_alert_channel}</code>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => downloadSmartTagPng(createdTag, stylePreset)}
                    className="flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-3 py-1.5 text-[11px] font-semibold text-[var(--text-inverse)] transition hover:brightness-95"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)]"
                  >
                    <Printer className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                    Print {activePresetMeta.label}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/?tag=${encodeURIComponent(createdTag.tag_id)}`;
                      if (navigator.clipboard) {
                        navigator.clipboard.writeText(url).then(() => {
                          toast.success("Scan Link Copied", url);
                        });
                      }
                    }}
                    className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)]"
                  >
                    <Copy className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                    Copy Scan Link
                  </button>
                  <a
                    href={`/?tag=${encodeURIComponent(createdTag.tag_id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-emerald)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
                    Finder Page
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setScanTagId(createdTag.tag_id);
                      setMode("scan");
                    }}
                    className="flex items-center gap-1.5 rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] px-3 py-1.5 text-[11px] font-semibold text-[var(--accent-mint)] transition hover:brightness-95"
                  >
                    <Radio className="h-3.5 w-3.5" />
                    Test Scan Now
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <form
            onSubmit={handleSimulateScan}
            className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-4"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Smart Tag ID *</span>
                <input
                  type="text"
                  required
                  list="smart-tag-scan-list"
                  value={scanTagId}
                  onChange={(e) => setScanTagId(e.target.value.toUpperCase())}
                  placeholder="FYN-TAG-CMRL01"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-emerald)] focus:outline-none"
                />
                <datalist id="smart-tag-scan-list">
                  {tags.map((t) => (
                    <option key={t.tag_id} value={t.tag_id}>
                      {t.item_label}
                    </option>
                  ))}
                </datalist>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Scan Location</span>
                <input
                  type="text"
                  required
                  value={scanLocation}
                  onChange={(e) => setScanLocation(e.target.value)}
                  placeholder="CMRL Central Gate B"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-emerald)] focus:outline-none"
                />
              </label>
            </div>

            <div className="flex justify-end">
              <GoldButton
                type="submit"
                variant="emerald"
                size="sm"
                loading={loading}
                leftIcon={Radio}
              >
                {loading ? "Sending Alert..." : "Send Test Scan Alert"}
              </GoldButton>
            </div>

            {scanResult && (
              <div className="rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] p-3.5 text-xs text-[var(--text-primary)]">
                <div className="flex items-center gap-2 font-semibold text-[var(--accent-mint)]">
                  <CheckCircle2 className="h-4 w-4" />
                  Finder Scan Alert Sent
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-[var(--text-muted)]">Item:</span> {scanResult.item_label}
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">Scan Count:</span>{" "}
                    <strong className="font-mono text-[var(--text-primary)]">{scanResult.scan_count}</strong>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">Alert Channel:</span>{" "}
                    <code className="font-mono text-[var(--accent-primary)]">
                      {scanResult.masked_alert_channel}
                    </code>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">Last Scan:</span> {scanResult.last_scan_location}
                  </div>
                </div>
              </div>
            )}
          </form>
        )}
      </div>
    </ModalShell>
  );
}
