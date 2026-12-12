import { useMemo, useState } from "react";
import {
  Camera,
  Coins,
  EyeOff,
  Filter,
  Lock,
  MapPin,
  PlusCircle,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck
} from "lucide-react";
import { CATEGORIES, resolveMediaUrl } from "../services/api";

function StatusBadge({ status }) {
  const palette = {
    open: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
    unclaimed: "border-cyan-500/40 bg-cyan-500/15 text-cyan-300",
    matched: "border-amber-500/40 bg-amber-500/15 text-amber-300",
    in_claim: "border-amber-500/40 bg-amber-500/15 text-amber-300",
    recovered: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
    refunded: "border-slate-600 bg-slate-800 text-slate-300"
  };
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
        palette[status] || "border-slate-700 bg-slate-800 text-slate-300"
      }`}
    >
      {status}
    </span>
  );
}

export default function FeedAndRadar({
  lostPosts = [],
  foundPosts = [],
  loading = false,
  onRefresh,
  onOpenLostModal,
  onOpenFoundModal,
  onStartVerify
}) {
  const [categoryFilter, setCategoryFilter] = useState("");
  const [query, setQuery] = useState("");

  const filteredLost = useMemo(() => {
    const q = query.trim().toLowerCase();
    return lostPosts.filter((p) => {
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.lost_location.toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q)
      );
    });
  }, [lostPosts, categoryFilter, query]);

  const filteredFound = useMemo(() => {
    const q = query.trim().toLowerCase();
    return foundPosts.filter((p) => {
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.found_location.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.venue_id || "").toLowerCase().includes(q)
      );
    });
  }, [foundPosts, categoryFilter, query]);

  return (
    <div className="space-y-6">
      {/* Action Hero Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-cyan-950/35 p-5 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
            <EyeOff className="h-3.5 w-3.5" />
            Zero-Leakage Network Active
          </div>
          <h2 className="text-lg font-bold tracking-tight text-white sm:text-xl">
            Chennai Transit &amp; Campus Recovery Radar
          </h2>
          <p className="max-w-2xl text-xs text-slate-400">
            Found items display RAM-blurred previews only with timestamps strictly stripped. Ownership unlocks
            only via Tier A cryptographic proofs or Tier B 5-Signal Forensic AI (&ge;75/100).
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={onOpenLostModal}
            className="flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-400"
          >
            <PlusCircle className="h-4 w-4" />
            Report Lost + Lock Reward
          </button>
          <button
            type="button"
            onClick={onOpenFoundModal}
            className="flex items-center gap-1.5 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
          >
            <Camera className="h-4 w-4" />
            Report Found (Zero-Leakage)
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search station, campus, item..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            >
              <option value="">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-300"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Radar (Cache Probe)
        </button>
      </div>

      {/* Two-Column Split: Lost Alerts + Zero-Leakage Found Items */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Lost Alerts */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-cyan-300">
              Owner Lost Alerts ({filteredLost.length})
            </h3>
            <span className="text-[11px] text-slate-400">14-Day Escrow Protected</span>
          </div>

          <div className="space-y-3">
            {filteredLost.map((item) => (
              <article
                key={item.id}
                className="rounded-xl border border-slate-800 bg-slate-900/80 p-4 transition hover:border-cyan-500/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-300">
                        {item.category}
                      </span>
                      <StatusBadge status={item.status} />
                      {item.smart_tag_id && (
                        <span className="rounded bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] text-indigo-300">
                          QR: {item.smart_tag_id}
                        </span>
                      )}
                    </div>
                    <h4 className="mt-1.5 text-sm font-semibold text-white">{item.title}</h4>
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="flex items-center justify-end gap-1 font-mono text-sm font-bold text-emerald-300 tabular-nums">
                      <Coins className="h-3.5 w-3.5" />₹{Number(item.reward_inr).toLocaleString("en-IN")}
                    </div>
                    <div className="text-[10px] uppercase text-slate-400">
                      {item.escrow_mode === "web3" ? "Polygon Web3" : "UPI Escrow"}
                      {item.escrow_status ? ` • ${item.escrow_status}` : ""}
                    </div>
                  </div>
                </div>

                {item.description && (
                  <p className="mt-1.5 text-xs text-slate-400">{item.description}</p>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-400">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="flex items-center gap-1 text-slate-300">
                      <MapPin className="h-3.5 w-3.5 text-cyan-400" />
                      {item.lost_location}
                    </span>
                    <span>Lost: {new Date(item.lost_at).toLocaleString()}</span>
                  </div>

                  <button
                    type="button"
                    disabled={item.status === "recovered" || item.status === "refunded"}
                    onClick={() => onStartVerify({ lostPostId: item.id })}
                    className="flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-40"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Verify Match
                  </button>
                </div>
              </article>
            ))}

            {filteredLost.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                No matching lost alerts found.
              </div>
            )}
          </div>
        </section>

        {/* Found Items (Zero-Leakage) */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-emerald-300">
              Found Items — Zero-Leakage ({filteredFound.length})
            </h3>
            <span className="text-[11px] text-slate-400">RAM-Blurred &bull; Timestamps Hidden</span>
          </div>

          <div className="space-y-3">
            {filteredFound.map((fp) => (
              <article
                key={fp.id}
                className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/80 transition hover:border-emerald-500/40"
              >
                <div className="grid sm:grid-cols-[150px_1fr]">
                  <div className="relative h-36 bg-slate-950 sm:h-full">
                    <img
                      src={resolveMediaUrl(fp.blurred_exterior_url)}
                      alt={`RAM-blurred ${fp.category} preview`}
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded bg-slate-950/85 px-1.5 py-0.5 text-[10px] font-medium text-cyan-300">
                      <EyeOff className="h-3 w-3" />
                      PII Blurred
                    </div>
                  </div>

                  <div className="flex flex-col justify-between p-4">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] uppercase text-emerald-300">
                            {fp.category}
                          </span>
                          <StatusBadge status={fp.status} />
                        </div>
                        <span
                          className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            fp.anti_theft_status === "stolen_ceir" || fp.anti_theft_status === "flagged"
                              ? "bg-rose-500/20 text-rose-300"
                              : fp.anti_theft_status === "clear"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-amber-500/15 text-amber-300"
                          }`}
                        >
                          {fp.anti_theft_status === "stolen_ceir" || fp.anti_theft_status === "flagged" ? (
                            <ShieldAlert className="h-3 w-3" />
                          ) : (
                            <ShieldCheck className="h-3 w-3" />
                          )}
                          CEIR: {fp.anti_theft_status}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center gap-1.5 text-sm font-medium text-white">
                        <MapPin className="h-4 w-4 shrink-0 text-emerald-400" />
                        <span>{fp.found_location}</span>
                      </div>

                      {fp.venue_id && (
                        <div className="mt-1 text-[11px] text-slate-400">
                          Custody Venue: <span className="font-mono text-slate-300">{fp.venue_id}</span>
                        </div>
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5">
                      <span className="flex items-center gap-1 text-[11px] text-slate-400">
                        <Lock className="h-3 w-3 text-slate-500" />
                        Date/Time Hidden (Zero-Leakage)
                      </span>

                      <button
                        type="button"
                        disabled={fp.status === "recovered"}
                        onClick={() => onStartVerify({ foundPostId: fp.id })}
                        className="rounded-lg bg-emerald-500/15 px-3 py-1 text-[11px] font-semibold text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-500/25 disabled:opacity-40"
                      >
                        Claim &amp; Verify
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}

            {filteredFound.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500">
                No matching found items.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
