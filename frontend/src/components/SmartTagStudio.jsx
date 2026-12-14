import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  Download,
  ExternalLink,
  PlusCircle,
  Printer,
  QrCode,
  Radio,
  ShieldCheck,
  Sparkles,
  Wifi
} from "lucide-react";
import { updateSmartTag } from "../services/api";
import { FynderWsClient } from "../services/ws";
import { BackendQrSvg } from "../utils/qrMatrix";
import { GlassCard, GoldButton, SkeletonLoader, StatusPill, useTheme, useToast } from "./ui/index.js";

const SmartTagPreview3D = lazy(() =>
  import("./three/SmartTagPreview3D.jsx").then((mod) => ({
    default: mod.SmartTagPreview3D
  }))
);

const STYLE_PRESETS = [
  { id: "keychain", label: "Keychain" },
  { id: "luggage", label: "Luggage" },
  { id: "sticker", label: "Sticker" }
];

function formatConnectionLabel(status) {
  if (status === "open") return "Live Alerts • Active";
  if (status === "reconnecting") return "Live Alerts • Reconnecting";
  if (status === "connecting") return "Live Alerts • Connecting";
  return "Live Alerts • Offline";
}

function formatAlertTitle(type) {
  if (type === "smart_tag_scanned" || type === "tag_scanned") return "Finder Location Alert";
  if (type === "found_post_created") return "New Found Item Logged";
  if (type === "handover_completed") return "Safe Pickup Completed";
  return "Tag Activity";
}

function isTagLost(status) {
  return status === "lost" || status === "lost_alert";
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawFallbackQrOnCanvas(ctx, seedStr, x, y, size) {
  const modules = 21;
  const cell = size / modules;
  let state = 0x811c9dc5;
  for (let i = 0; i < seedStr.length; i += 1) {
    state ^= seedStr.charCodeAt(i);
    state = Math.imul(state, 0x01000193);
  }
  state = state >>> 0;

  ctx.fillStyle = "#090d16";
  for (let r = 0; r < modules; r += 1) {
    for (let c = 0; c < modules; c += 1) {
      const inTopLeft = r < 7 && c < 7;
      const inTopRight = r < 7 && c >= modules - 7;
      const inBottomLeft = r >= modules - 7 && c < 7;
      let filled = false;
      if (inTopLeft || inTopRight || inBottomLeft) {
        const lr = r >= modules - 7 ? r - (modules - 7) : r;
        const lc = c >= modules - 7 ? c - (modules - 7) : c;
        filled = lr === 0 || lr === 6 || lc === 0 || lc === 6 || (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4);
      } else if (r === 6 || c === 6) {
        filled = (r + c) % 2 === 0;
      } else {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        filled = ((state >>> 24) & 1) === 1;
      }
      if (filled) {
        ctx.fillRect(x + c * cell, y + r * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
}

export function downloadSmartTagPng(tag, stylePreset = "keychain") {
  if (!tag || typeof document === "undefined") return;
  const width = 720;
  const height = 400;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Obsidian-Emerald background
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, "#050E0C");
  grad.addColorStop(1, "#0C241E");
  ctx.fillStyle = grad;
  drawRoundedRect(ctx, 0, 0, width, height, 28);
  ctx.fill();

  // Champagne-Gold border
  ctx.strokeStyle = "#E2B45C";
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 10, 10, width - 20, height - 20, 22);
  ctx.stroke();

  // White QR container on left
  const qrBoxSize = 230;
  const qrX = 42;
  const qrY = 85;
  ctx.fillStyle = "#FFFFFF";
  drawRoundedRect(ctx, qrX, qrY, qrBoxSize, qrBoxSize, 18);
  ctx.fill();

  // Header & Text on right
  const textX = 304;
  ctx.fillStyle = "#E2B45C";
  ctx.font = "bold 16px sans-serif";
  ctx.fillText(`FYNDER • ${(stylePreset || "keychain").toUpperCase()} TAG`, textX + 38, 92);

  ctx.fillStyle = "#F8FAFC";
  ctx.font = "bold 28px sans-serif";
  const label = (tag.item_label || "Protected Asset").slice(0, 26);
  ctx.fillText(label, textX, 140);

  ctx.fillStyle = "#34D399";
  ctx.font = "bold 20px monospace";
  ctx.fillText(tag.tag_id || "FYN-TAG-01", textX, 182);

  ctx.fillStyle = "#CBD5E1";
  ctx.font = "16px sans-serif";
  ctx.fillText("Scan if found • Private & Rewarded", textX, 232);

  ctx.fillStyle = "#94A3B8";
  ctx.font = "14px sans-serif";
  ctx.fillText("Zero-PII alert • Phone & email stay hidden", textX, 262);

  if (tag.reward_offer > 0) {
    ctx.fillStyle = "#E2B45C";
    ctx.font = "bold 18px sans-serif";
    ctx.fillText(`Finder Reward: ₹${tag.reward_offer}`, textX, 304);
  }

  const finishWithQr = () => {
    const triggerDownload = () => {
      const link = document.createElement("a");
      link.download = `${tag.tag_id || "fynder-smart-tag"}-${stylePreset}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    };

    if (tag.qr_svg) {
      const svgBlob = new Blob([tag.qr_svg], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, qrX + 15, qrY + 15, qrBoxSize - 30, qrBoxSize - 30);
        URL.revokeObjectURL(url);
        triggerDownload();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        drawFallbackQrOnCanvas(ctx, tag.tag_id || "FYNDER-TAG-01", qrX + 18, qrY + 18, qrBoxSize - 36);
        triggerDownload();
      };
      img.src = url;
      return;
    }

    drawFallbackQrOnCanvas(ctx, tag.tag_id || "FYNDER-TAG-01", qrX + 18, qrY + 18, qrBoxSize - 36);
    triggerDownload();
  };

  const brandImg = new Image();
  brandImg.onload = () => {
    ctx.drawImage(brandImg, textX, 71, 28, 28);
    finishWithQr();
  };
  brandImg.onerror = finishWithQr;
  brandImg.src = "/fynder-logo.png";
}

export default function SmartTagStudio({ tags = [], onOpenTagModal }) {
  const { lowPowerMode } = useTheme();
  const toast = useToast();
  const [wsStatus, setWsStatus] = useState("connecting");
  const [liveAlerts, setLiveAlerts] = useState([]);
  const [selectedTagId, setSelectedTagId] = useState("");
  const [stylePreset, setStylePreset] = useState("keychain");
  const [tagOverrides, setTagOverrides] = useState({});

  // Lost Mode editor state for the active tag
  const [finderNote, setFinderNote] = useState("");
  const [rewardOffer, setRewardOffer] = useState("");
  const [savingLostMode, setSavingLostMode] = useState(false);

  const mergedTags = useMemo(
    () => tags.map((t) => (tagOverrides[t.tag_id] ? { ...t, ...tagOverrides[t.tag_id] } : t)),
    [tags, tagOverrides]
  );

  const activeTag = mergedTags.find((t) => t.tag_id === selectedTagId) || mergedTags[0] || null;

  useEffect(() => {
    if (activeTag) {
      setFinderNote(activeTag.finder_note || "");
      setRewardOffer(activeTag.reward_offer ? String(activeTag.reward_offer) : "");
    }
  }, [activeTag]);

  useEffect(() => {
    const client = new FynderWsClient("/alerts/global", {
      onStatusChange: setWsStatus,
      onMessage: (ev) => {
        if (!ev || ev.type === "subscribed" || ev.type === "pong") return;
        setLiveAlerts((prev) => [{ ...ev, receivedAt: new Date().toLocaleTimeString() }, ...prev].slice(0, 15));
      }
    });
    client.connect();
    return () => client.close();
  }, []);

  const handleSaveLostMode = async (nextStatus) => {
    if (!activeTag) return;
    setSavingLostMode(true);
    try {
      const parsedReward = rewardOffer.trim() ? Math.max(0, parseInt(rewardOffer.trim(), 10) || 0) : 0;
      const updated = await updateSmartTag(activeTag.tag_id, {
        status: nextStatus,
        finder_note: finderNote.trim() || null,
        reward_offer: parsedReward
      });
      setTagOverrides((prev) => ({
        ...prev,
        [activeTag.tag_id]: {
          ...updated,
          status: updated?.status || nextStatus,
          finder_note: updated?.finder_note ?? (finderNote.trim() || null),
          reward_offer: updated?.reward_offer ?? parsedReward
        }
      }));
      toast.success(
        nextStatus === "lost" ? "Lost Mode Enabled" : "Tag Set to Protected",
        `${activeTag.tag_id} updated.`
      );
    } catch (err) {
      toast.error("Update Failed", err?.detail || err?.message || "Could not update Smart Tag status.");
    } finally {
      setSavingLostMode(false);
    }
  };

  return (
    <div className="space-y-6">
      <GlassCard
        variant="elevated"
        padding="md"
        className="flex flex-col justify-between gap-4 rounded-2xl p-5 sm:flex-row sm:items-center"
      >
        <div>
          <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
            Smart QR Tags
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            Attach printable QR stickers to laptops, phones, and bags. Anyone who finds your item can send a
            private location alert without ever seeing your phone number or email.
          </p>
        </div>

        <GoldButton
          type="button"
          variant="primary"
          size="md"
          onClick={() => onOpenTagModal({ mode: "create", tag: null })}
          leftIcon={<PlusCircle className="h-4 w-4" />}
          className="self-start sm:self-auto"
        >
          Create Smart Tag
        </GoldButton>
      </GlassCard>

      {/* Interactive 3D Smart Tag Studio Preview + Actions */}
      <GlassCard variant="default" padding="md" className="grid gap-5 rounded-2xl p-5 md:grid-cols-5 md:items-center">
        <div className="space-y-3 md:col-span-2">
          <div className="flex items-center gap-2">
            <StatusPill tone="gold" icon={<Sparkles className="h-3 w-3" />} size="xs">
              Tag Preview
            </StatusPill>
            <StatusPill tone={lowPowerMode ? "neutral" : "emerald"} size="xs">
              {lowPowerMode ? "2D View" : "Interactive 3D"}
            </StatusPill>
          </div>
          <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
            {activeTag ? activeTag.item_label : "FYNDER Asset Tag Preview"}
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Preview your Smart Tag before printing. Linked tag:{" "}
            <span className="font-mono font-medium text-[var(--accent-primary)]">
              {activeTag ? activeTag.tag_id : "FYNDER-TAG-01"}
            </span>
          </p>

          {/* Style Preset Selector */}
          <div className="flex flex-wrap gap-2 pt-1">
            {STYLE_PRESETS.map((preset) => {
              const active = stylePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setStylePreset(preset.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-[var(--accent-primary)] text-[var(--text-inverse)]"
                      : "border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {activeTag && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => downloadSmartTagPng(activeTag, stylePreset)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)]"
              >
                <Download className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                Download PNG
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)]"
              >
                <Printer className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                Print Tag
              </button>
              <a
                href={`/?tag=${encodeURIComponent(activeTag.tag_id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-mint)] transition hover:brightness-95"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Preview Finder Page
              </a>
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] md:col-span-3">
          <Suspense fallback={<SkeletonLoader variant="card" className="h-64 w-full" />}>
            <SmartTagPreview3D
              qrValue={activeTag?.tag_id || "FYNDER-TAG-01"}
              stylePreset={stylePreset}
              lowPowerMode={lowPowerMode}
              className="h-64 w-full"
            />
          </Suspense>
        </div>
      </GlassCard>

      {/* Lost Mode Control Card for Selected Tag */}
      {activeTag && (
        <GlassCard variant="default" padding="md" className="rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <AlertTriangle
                  className={`h-4 w-4 ${
                    isTagLost(activeTag.status) ? "text-[var(--accent-gold)]" : "text-[var(--accent-emerald)]"
                  }`}
                />
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  Lost Mode &amp; Finder Message — {activeTag.item_label}
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Switch between Protected and Lost Mode to display a custom note and optional reward to anyone scanning
                your tag.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={savingLostMode}
                onClick={() => handleSaveLostMode(isTagLost(activeTag.status) ? "active" : "lost")}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  isTagLost(activeTag.status)
                    ? "border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] text-[var(--accent-mint)]"
                    : "bg-[var(--accent-primary)] text-[var(--text-inverse)]"
                }`}
              >
                {isTagLost(activeTag.status) ? "Mark as Protected" : "Activate Lost Mode"}
              </button>
            </div>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Finder Note (shown on scan page, max 240 chars)
              </span>
              <input
                type="text"
                maxLength={240}
                value={finderNote}
                onChange={(e) => setFinderNote(e.target.value)}
                placeholder="e.g. Left on CMRL Green Line — please hand to station helpdesk."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Optional Reward (₹ INR)
              </span>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  step={50}
                  value={rewardOffer}
                  onChange={(e) => setRewardOffer(e.target.value)}
                  placeholder="500"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
                <GoldButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={savingLostMode}
                  onClick={() => handleSaveLostMode(isTagLost(activeTag.status) ? "lost" : "active")}
                >
                  Save
                </GoldButton>
              </div>
            </label>
          </div>
        </GlassCard>
      )}

      {/* Live Tag Alerts Stream */}
      <GlassCard variant="default" padding="md" className="rounded-2xl p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-display text-sm font-bold text-[var(--text-primary)]">
            <BellRing className="h-4 w-4 text-[var(--accent-emerald)]" />
            Live tag alerts
          </div>
          <StatusPill
            tone={wsStatus === "open" ? "emerald" : "gold"}
            size="xs"
            dot
            pulse={wsStatus === "open"}
            icon={<Wifi className="h-3 w-3" />}
          >
            {formatConnectionLabel(wsStatus)}
          </StatusPill>
        </div>

        {liveAlerts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 py-5 text-center text-xs text-[var(--text-muted)]">
            Scan any tag below to test an instant finder alert.
          </div>
        ) : (
          <div className="space-y-2">
            {liveAlerts.map((al, i) => (
              <div
                key={`${al.tag_id || al.found_post_id || "ev"}-${i}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Radio className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
                  <span className="font-semibold text-[var(--text-primary)]">{formatAlertTitle(al.type)}</span>
                  <span className="text-[var(--text-secondary)]">
                    {al.item_label || al.found_post_id || "Smart Tag"}
                    {al.scan_location ? ` @ ${al.scan_location}` : ""}
                  </span>
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">{al.receivedAt}</span>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Tags Grid */}
      <div className="grid gap-4 md:grid-cols-2">
        {mergedTags.map((tag) => {
          const isSelected = activeTag?.tag_id === tag.tag_id;
          const lost = isTagLost(tag.status);
          return (
            <GlassCard
              as="article"
              key={tag.tag_id}
              variant={isSelected ? "elevated" : "default"}
              padding="md"
              interactive
              onClick={() => setSelectedTagId(tag.tag_id)}
              className={`flex flex-col gap-4 rounded-2xl p-5 sm:flex-row sm:items-center ${
                isSelected ? "ring-1 ring-[var(--accent-primary)]" : ""
              }`}
            >
              <div className="shrink-0 self-center">
                <BackendQrSvg svgMarkup={tag.qr_svg} fallbackValue={tag.tag_id} size={118} />
              </div>

              <div className="min-w-0 flex-1 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusPill tone="neutral" size="xs">
                    {tag.category}
                  </StatusPill>
                  <StatusPill tone={lost ? "gold" : "emerald"} size="xs">
                    {lost ? "Lost Mode" : "Protected"}
                  </StatusPill>
                </div>

                <h3 className="truncate font-display text-sm font-bold text-[var(--text-primary)]">
                  {tag.item_label}
                </h3>
                <div className="font-mono text-xs font-medium text-[var(--accent-primary)]">
                  {tag.tag_id}
                </div>

                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                  <span className="flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
                    Private Channel: {tag.masked_alert_channel}
                  </span>
                  <span>Scans: {tag.scan_count}</span>
                </div>
                {tag.last_scan_location && (
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Last Scan: {tag.last_scan_location}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <GoldButton
                    type="button"
                    variant="emerald"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenTagModal({ mode: "scan", tag });
                    }}
                    leftIcon={<Radio className="h-3.5 w-3.5" />}
                  >
                    Test Scan
                  </GoldButton>
                  <GoldButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenTagModal({ mode: "create", tag });
                    }}
                    leftIcon={<QrCode className="h-3.5 w-3.5" />}
                  >
                    Sticker View
                  </GoldButton>
                </div>
              </div>
            </GlassCard>
          );
        })}
      </div>
    </div>
  );
}
