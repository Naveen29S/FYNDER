import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Printer, QrCode, Radio, ShieldCheck } from "lucide-react";
import ModalShell from "./ModalShell";
import { CATEGORIES, createSmartTag, scanSmartTag } from "../../services/api";
import { BackendQrSvg } from "../../utils/qrMatrix";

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
  const [mode, setMode] = useState(initialMode); // "create" | "scan"
  const [itemLabel, setItemLabel] = useState("");
  const [category, setCategory] = useState("bag");
  const [customTagId, setCustomTagId] = useState("");

  const [scanTagId, setScanTagId] = useState("");
  const [scanLocation, setScanLocation] = useState("CMRL Central Gate B");

  const [createdTag, setCreatedTag] = useState(null);
  const [scanResult, setScanResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setMode(initialMode);
    setScanResult(null);
    if (selectedTag) {
      setCreatedTag(selectedTag);
      setScanTagId(selectedTag.tag_id);
    } else {
      setCreatedTag(null);
      setScanTagId(tags[0]?.tag_id || "");
    }
  }, [open, initialMode, selectedTag, tags]);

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
      const tag = await createSmartTag(payload);
      setCreatedTag(tag);
      setScanTagId(tag.tag_id);
      setItemLabel("");
      setCustomTagId("");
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
      if (onTagScanned) onTagScanned(res);
    } catch (err) {
      setError(err?.detail || err?.message || "Smart tag scan failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="FYNDER Smart QR Asset Tag Studio"
      subtitle="Generate printable zero-PII QR stickers or simulate an anonymous scan-to-alert pushed over WebSocket."
      badge={
        <span className="rounded-full border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-medium text-cyan-300">
          Zero-PII QR Recovery
        </span>
      }
      maxWidth="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setMode("create")}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
              mode === "create"
                ? "border-cyan-400 bg-cyan-500/15 text-cyan-200"
                : "border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200"
            }`}
          >
            <QrCode className="h-3.5 w-3.5" />
            Generate Printable Sticker
          </button>
          <button
            type="button"
            onClick={() => setMode("scan")}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
              mode === "scan"
                ? "border-emerald-400 bg-emerald-500/15 text-emerald-200"
                : "border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200"
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            Simulate Anonymous Scan-to-Alert
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {mode === "create" ? (
          <div className="space-y-4">
            <form onSubmit={handleCreate} className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs text-slate-300">Asset Label *</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={160}
                    value={itemLabel}
                    onChange={(e) => setItemLabel(e.target.value)}
                    placeholder="e.g. Sony WH-1000XM5 Case / College ID Holder"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs text-slate-300">Category</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs text-slate-300">Custom Tag ID (Optional)</span>
                  <input
                    type="text"
                    value={customTagId}
                    onChange={(e) => setCustomTagId(e.target.value.toUpperCase())}
                    placeholder="Auto-generated if blank"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                >
                  {loading ? "Generating QR..." : "Generate Smart QR Tag"}
                </button>
              </div>
            </form>

            {createdTag && (
              <div className="flex flex-col items-center gap-4 rounded-xl border border-cyan-500/30 bg-slate-950 p-4 sm:flex-row">
                <BackendQrSvg
                  svgMarkup={createdTag.qr_svg}
                  fallbackValue={createdTag.tag_id}
                  size={150}
                />
                <div className="flex-1 space-y-2 text-xs">
                  <div className="flex items-center gap-2 text-sm font-semibold text-white">
                    <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    {createdTag.item_label}
                  </div>
                  <div className="font-mono text-cyan-300">{createdTag.tag_id}</div>
                  <div className="text-slate-400">
                    Masked Alert Channel:{" "}
                    <code className="rounded bg-slate-900 px-1.5 py-0.5 text-emerald-300">
                      {createdTag.masked_alert_channel}
                    </code>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Owner Hash: <span className="font-mono">{createdTag.owner_hash}</span> (Zero phone/email embedded)
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-slate-800"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print Sticker
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScanTagId(createdTag.tag_id);
                        setMode("scan");
                      }}
                      className="flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
                    >
                      <Radio className="h-3.5 w-3.5" />
                      Test Scan Now
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSimulateScan} className="space-y-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs text-slate-300">Smart Tag ID *</span>
                <input
                  type="text"
                  required
                  list="smart-tag-scan-list"
                  value={scanTagId}
                  onChange={(e) => setScanTagId(e.target.value.toUpperCase())}
                  placeholder="FYN-TAG-CMRL01"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-xs text-white focus:border-emerald-500 focus:outline-none"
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
                <span className="text-xs text-slate-300">Scanner Transit Location</span>
                <input
                  type="text"
                  required
                  value={scanLocation}
                  onChange={(e) => setScanLocation(e.target.value)}
                  placeholder="CMRL Central Gate B"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                />
              </label>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={loading}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                <Radio className="h-3.5 w-3.5" />
                {loading ? "Dispatching WS Alert..." : "Simulate Anonymous Scan"}
              </button>
            </div>

            {scanResult && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs text-emerald-100">
                <div className="flex items-center gap-2 font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  Anonymous Scan Alert Dispatched via Queue + WebSocket
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-slate-400">Item:</span> {scanResult.item_label}
                  </div>
                  <div>
                    <span className="text-slate-400">Scan Count:</span>{" "}
                    <strong className="font-mono text-white">{scanResult.scan_count}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Masked Channel:</span>{" "}
                    <code className="text-cyan-300">{scanResult.masked_alert_channel}</code>
                  </div>
                  <div>
                    <span className="text-slate-400">Last Scan:</span> {scanResult.last_scan_location}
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
