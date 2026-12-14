import { Suspense, lazy, useEffect, useState } from "react";
import { BellRing, PlusCircle, QrCode, Radio, ShieldCheck, Sparkles, Wifi } from "lucide-react";
import { FynderWsClient } from "../services/ws";
import { BackendQrSvg } from "../utils/qrMatrix";
import { GlassCard, GoldButton, SkeletonLoader, StatusPill, useTheme } from "./ui/index.js";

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
  if (status === "open") return "Connected";
  if (status === "reconnecting") return "Reconnecting...";
  if (status === "connecting") return "Connecting...";
  return "Offline";
}

export default function SmartTagStudio({ tags = [], onOpenTagModal }) {
  const { lowPowerMode } = useTheme();
  const [wsStatus, setWsStatus] = useState("connecting");
  const [liveAlerts, setLiveAlerts] = useState([]);
  const [selectedTagId, setSelectedTagId] = useState("");
  const [stylePreset, setStylePreset] = useState("keychain");

  const activeTag = tags.find((t) => t.tag_id === selectedTagId) || tags[0] || null;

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

      {/* Interactive 3D Smart Tag Studio Preview */}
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
                  <span className="font-semibold text-[var(--text-primary)]">{al.type}</span>
                  <span className="text-[var(--text-secondary)]">
                    {al.item_label || al.found_post_id}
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
        {tags.map((tag) => {
          const isSelected = activeTag?.tag_id === tag.tag_id;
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
                  <StatusPill tone={tag.status === "lost_alert" ? "gold" : "emerald"} size="xs">
                    {tag.status === "lost_alert" ? "Lost Alert" : "Active"}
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
