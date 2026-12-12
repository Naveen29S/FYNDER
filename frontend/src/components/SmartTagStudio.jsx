import { useEffect, useState } from "react";
import { BellRing, PlusCircle, QrCode, Radio, ShieldCheck, Wifi } from "lucide-react";
import { FynderWsClient } from "../services/ws";
import { BackendQrSvg } from "../utils/qrMatrix";

export default function SmartTagStudio({ tags = [], onOpenTagModal }) {
  const [wsStatus, setWsStatus] = useState("connecting");
  const [liveAlerts, setLiveAlerts] = useState([]);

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
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-bold text-white">FYNDER Smart QR Asset Tags</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Attach printable zero-PII QR stickers to laptops, phones, and bags. Anyone scanning sends an
            anonymous location ping over WebSocket without ever seeing your phone or email.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenTagModal({ mode: "create", tag: null })}
          className="flex items-center gap-1.5 self-start rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 hover:bg-cyan-400 sm:self-auto"
        >
          <PlusCircle className="h-4 w-4" />
          Generate QR Recovery Tag
        </button>
      </div>

      {/* Live WebSocket Alerts Stream */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
            <BellRing className="h-4 w-4" />
            Live Anonymous Scan &amp; Anti-Theft WS Feed
          </div>
          <span className="flex items-center gap-1.5 rounded-full bg-slate-900 px-2.5 py-0.5 font-mono text-[10px] text-slate-300">
            <Wifi className={`h-3 w-3 ${wsStatus === "open" ? "text-emerald-400" : "text-amber-400"}`} />
            alerts/global: {wsStatus}
          </span>
        </div>

        {liveAlerts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-800 py-4 text-center text-xs text-slate-500">
            Listening on <code>WS /api/v1/ws/alerts/global</code>. Click &ldquo;Simulate Scan&rdquo; on any tag
            below to see instant real-time alert push.
          </div>
        ) : (
          <div className="space-y-2">
            {liveAlerts.map((al, i) => (
              <div
                key={`${al.tag_id || al.found_post_id || "ev"}-${i}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <Radio className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="font-semibold text-white">{al.type}</span>
                  <span className="text-slate-300">
                    {al.item_label || al.found_post_id}
                    {al.scan_location ? ` @ ${al.scan_location}` : ""}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-400">{al.receivedAt}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tags Grid */}
      <div className="grid gap-4 md:grid-cols-2">
        {tags.map((tag) => (
          <article
            key={tag.tag_id}
            className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/80 p-4 sm:flex-row sm:items-center"
          >
            <div className="shrink-0 self-center">
              <BackendQrSvg svgMarkup={tag.qr_svg} fallbackValue={tag.tag_id} size={118} />
            </div>

            <div className="min-w-0 flex-1 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-300">
                  {tag.category}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    tag.status === "lost_alert"
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-emerald-500/15 text-emerald-300"
                  }`}
                >
                  {tag.status}
                </span>
              </div>

              <h3 className="truncate text-sm font-semibold text-white">{tag.item_label}</h3>
              <div className="font-mono text-xs text-cyan-300">{tag.tag_id}</div>

              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-400">
                <span className="flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  Channel: {tag.masked_alert_channel}
                </span>
                <span>Scans: {tag.scan_count}</span>
              </div>
              {tag.last_scan_location && (
                <div className="text-[11px] text-slate-300">Last Scan: {tag.last_scan_location}</div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenTagModal({ mode: "scan", tag })}
                  className="flex items-center gap-1 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-500/25"
                >
                  <Radio className="h-3.5 w-3.5" />
                  Simulate Scan
                </button>
                <button
                  type="button"
                  onClick={() => onOpenTagModal({ mode: "create", tag })}
                  className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-[11px] text-slate-200 hover:bg-slate-800"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  Sticker View
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
