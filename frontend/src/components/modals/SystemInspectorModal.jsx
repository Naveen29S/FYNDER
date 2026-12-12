import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Flame,
  KeyRound,
  RefreshCw,
  Server,
  ShieldAlert,
  Trash2,
  Zap
} from "lucide-react";
import ModalShell from "./ModalShell";
import {
  PERSONA_PRESETS,
  clearTelemetry,
  getHealthReady,
  getSystemHealth,
  getSystemResilience,
  getSystemServices,
  listFoundPosts,
  runCronSweep,
  setManualAuth,
  subscribeTelemetry,
  switchPersona,
  verifyMatch
} from "../../services/api";

export default function SystemInspectorModal({
  open,
  onClose,
  auth,
  lostPosts = [],
  foundPosts = [],
  onDataMutated
}) {
  const [telemetry, setTelemetry] = useState({ events: [], summary: {} });
  const [health, setHealth] = useState(null);
  const [ready, setReady] = useState(null);
  const [services, setServices] = useState(null);
  const [resilience, setResilience] = useState(null);
  const [loading, setLoading] = useState(false);

  const [burstLog, setBurstLog] = useState(null);
  const [burstRunning, setBurstRunning] = useState(false);
  const [cronResult, setCronResult] = useState(null);
  const [cronRunning, setCronRunning] = useState(false);
  const [gatewayKeyInput, setGatewayKeyInput] = useState(auth?.gatewayApiKey || "");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    return subscribeTelemetry(setTelemetry);
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setActionError("");
    try {
      const [h, r, s, res] = await Promise.all([
        getSystemHealth(),
        getHealthReady().catch((err) => ({ status: "unready", error: err.detail })),
        getSystemServices(false),
        getSystemResilience()
      ]);
      setHealth(h);
      setReady(r);
      setServices(s);
      setResilience(res);
    } catch (err) {
      setActionError(err?.detail || err?.message || "Failed to fetch system diagnostics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      refreshAll();
    }
  }, [open, refreshAll]);

  const handleCacheProbe = async () => {
    setActionError("");
    try {
      await listFoundPosts();
      await listFoundPosts();
      await refreshAll();
    } catch (err) {
      setActionError(err?.detail || err?.message || "Cache probe failed.");
    }
  };

  const handleBurst429Test = async () => {
    const lpId = lostPosts[0]?.id || "lost-iitm-backpack-002";
    const fpId = foundPosts[0]?.id || "found-iitm-backpack-002";
    setBurstRunning(true);
    setActionError("");
    const results = [];
    try {
      for (let i = 1; i <= 12; i += 1) {
        try {
          await verifyMatch({
            lost_post_id: lpId,
            found_post_id: fpId,
            claimant_id: auth?.user?.id || "usr-citizen-ananya"
          });
          results.push({ attempt: i, status: 200, info: "Allowed" });
        } catch (err) {
          results.push({
            attempt: i,
            status: err?.status || 0,
            info: err?.status === 429 ? `429 Blocked (Retry-After: ${err.retryAfter || 1}s)` : err?.detail
          });
          if (err?.status === 429) {
            break;
          }
        }
      }
      setBurstLog(results);
      await refreshAll();
    } finally {
      setBurstRunning(false);
    }
  };

  const handleRunCron = async () => {
    setCronRunning(true);
    setActionError("");
    setCronResult(null);
    try {
      const res = await runCronSweep();
      setCronResult(res);
      await refreshAll();
      if (onDataMutated) onDataMutated();
    } catch (err) {
      setActionError(
        err?.status === 401 || err?.status === 403
          ? `RBAC Enforced (HTTP ${err.status}): ${err.detail}`
          : err?.detail || err?.message || "Cron sweep failed."
      );
    } finally {
      setCronRunning(false);
    }
  };

  const handlePersonaChange = async (presetKey) => {
    setActionError("");
    try {
      await switchPersona(presetKey, { gatewayApiKey: gatewayKeyInput });
    } catch (err) {
      setActionError(err?.detail || err?.message || "Token mint failed.");
    }
  };

  const handleSaveGatewayKey = () => {
    setManualAuth({
      accessToken: auth?.accessToken || "",
      gatewayApiKey: gatewayKeyInput,
      user: auth?.user,
      presetKey: auth?.presetKey || "custom"
    });
  };

  const cacheStats = resilience?.cache;
  const rateStats = resilience?.rate_limiter;
  const queueStats = resilience?.queue || health?.queue;
  const cronStats = resilience?.cron || health?.cron;
  const breakers = resilience?.circuit_breakers || health?.circuit_breakers || {};

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="System Health, Cache & Resilience Inspector"
      subtitle="Live observability across Caching, Rate Limiting, Circuit Breakers, Retries, Service Discovery, Queues & Cron Jobs."
      badge={
        <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
          {health?.environment?.toUpperCase() || "SANDBOX"} &bull; {ready?.status?.toUpperCase() || "..."}
        </span>
      }
      maxWidth="max-w-5xl"
    >
      <div className="space-y-4 text-xs">
        {/* Top Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/80 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={refreshAll}
              disabled={loading}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh Snapshot
            </button>
            <button
              type="button"
              onClick={handleCacheProbe}
              className="flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 font-semibold text-cyan-200 hover:bg-cyan-500/25"
            >
              <Database className="h-3.5 w-3.5" />
              Probe Cache (x2 GET)
            </button>
            <button
              type="button"
              onClick={handleBurst429Test}
              disabled={burstRunning}
              title="Fires rapid requests past the 10 req/min claims limit (triggers 60s window)"
              className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
            >
              <Flame className="h-3.5 w-3.5" />
              {burstRunning ? "Bursting..." : "Run 429 Burst Test (60s window)"}
            </button>
            <button
              type="button"
              onClick={handleRunCron}
              disabled={cronRunning}
              className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              <Clock className="h-3.5 w-3.5" />
              {cronRunning ? "Sweeping..." : "Trigger 14d Cron Sweep"}
            </button>
          </div>
          <div className="text-[11px] text-slate-400">
            Client Hit Rate:{" "}
            <strong className="font-mono text-emerald-300">{telemetry.summary?.hitRatePct ?? 0}%</strong> (
            {telemetry.summary?.cacheHits ?? 0} HIT / {telemetry.summary?.cacheMisses ?? 0} MISS)
          </div>
        </div>

        {actionError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{actionError}</span>
          </div>
        )}

        {burstLog && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3">
            <div className="mb-1.5 font-semibold text-rose-200">
              Claims Endpoint Rate-Limit Burst Result (10 req/min limit)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {burstLog.map((b) => (
                <span
                  key={b.attempt}
                  className={`rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                    b.status === 429
                      ? "border-rose-500/50 bg-rose-500/20 text-rose-200"
                      : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  }`}
                >
                  #{b.attempt}: {b.status} {b.status === 429 ? b.info : ""}
                </span>
              ))}
            </div>
          </div>
        )}

        {cronResult && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-emerald-100">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              Cron Sweep Completed
            </div>
            <div className="mt-1 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
              <div>Auto-Refunded: {cronResult.summary?.auto_refunded_count ?? 0}</div>
              <div>Venues Rolled Up: {cronResult.summary?.venues_rolled_up ?? 0}</div>
              <div>Expired OTPs Pruned: {cronResult.summary?.expired_otps_pruned ?? 0}</div>
              <div>Stale Services Pruned: {cronResult.summary?.stale_services_pruned ?? 0}</div>
            </div>
          </div>
        )}

        {/* Top Metric Cards */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between text-slate-400">
              <span>Server Cache ({cacheStats?.backend || "memory"})</span>
              <Database className="h-4 w-4 text-cyan-400" />
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
              {cacheStats?.hit_rate_pct ?? 0}% Hit Rate
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {cacheStats?.hits ?? 0} hits &bull; {cacheStats?.misses ?? 0} misses &bull;{" "}
              {cacheStats?.invalidations ?? 0} invalidations
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between text-slate-400">
              <span>Rate Limiter ({rateStats?.backend || "memory"})</span>
              <ShieldAlert className="h-4 w-4 text-rose-400" />
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
              {rateStats?.total_blocked_429 ?? 0} Blocked (429)
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              API: {rateStats?.api_rpm ?? 100} rpm &bull; Claims: {rateStats?.claims_rpm ?? 10} rpm
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between text-slate-400">
              <span>Queue ({queueStats?.backend || "asyncio_queue"})</span>
              <Cpu className="h-4 w-4 text-indigo-400" />
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
              Pending: {queueStats?.pending_queue_depth ?? 0} &bull; DLQ: {queueStats?.dlq_depth ?? 0}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Done: {queueStats?.job_counts_by_status?.completed ?? 0} &bull; Retries:{" "}
              {resilience?.retries?.total_retries ?? 0}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between text-slate-400">
              <span>Cron &amp; Timeouts</span>
              <Clock className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-1 font-mono text-lg font-bold text-white tabular-nums">
              {cronStats?.total_runs ?? 0} Sweeps
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Req Timeout: {resilience?.timeouts?.request_timeout_seconds ?? 8}s &bull; Upstream:{" "}
              {resilience?.timeouts?.upstream_timeout_seconds ?? 4}s
            </div>
          </div>
        </div>

        {/* Circuit Breakers & Service Discovery */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="mb-2.5 flex items-center gap-2 font-semibold text-white">
              <Zap className="h-4 w-4 text-amber-400" />
              Circuit Breakers (CLOSED / OPEN / HALF_OPEN)
            </div>
            <div className="space-y-2">
              {Object.values(breakers).map((cb) => (
                <div
                  key={cb.name}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2"
                >
                  <div>
                    <div className="font-mono font-semibold text-slate-200">{cb.name}</div>
                    <div className="text-[11px] text-slate-400">
                      Failures: {cb.failure_count}/{cb.failure_threshold} &bull; Short-circuits:{" "}
                      {cb.total_short_circuits}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold ${
                      cb.state === "OPEN"
                        ? "bg-rose-500/20 text-rose-300"
                        : cb.state === "HALF_OPEN"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {cb.state}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
            <div className="mb-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-white">
                <Server className="h-4 w-4 text-cyan-400" />
                Service Discovery ({services?.backend || "memory"})
              </div>
              <span className="text-[11px] text-slate-400">{services?.count ?? 0} active instances</span>
            </div>
            <div className="space-y-2">
              {(services?.services || []).map((inst) => (
                <div
                  key={inst.instance_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 px-3 py-2"
                >
                  <div>
                    <div className="font-mono font-semibold text-slate-200">
                      {inst.service_name} &bull; {inst.instance_id}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {inst.host}:{inst.port} &bull; TTL left: {inst.ttl_remaining_seconds}s
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      inst.healthy ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    {inst.healthy ? "healthy" : "stale"}
                  </span>
                </div>
              ))}
              {(!services?.services || services.services.length === 0) && (
                <div className="text-slate-500">No active instances registered yet.</div>
              )}
            </div>
          </div>
        </div>

        {/* API Gateway Persona & Auth Debugger */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-white">
              <KeyRound className="h-4 w-4 text-cyan-400" />
              API Gateway RBAC Persona &amp; Live Key
            </div>
            <span className="text-[11px] text-slate-400">
              Current: <strong className="text-cyan-300">{auth?.user?.display_alias}</strong> (
              <code>{auth?.user?.role}</code>)
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              value={auth?.presetKey || "citizen_ananya"}
              onChange={(e) => handlePersonaChange(e.target.value)}
              aria-label="Gateway Persona"
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              {Object.values(PERSONA_PRESETS).map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label} ({p.role})
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <input
                type="password"
                value={gatewayKeyInput}
                onChange={(e) => setGatewayKeyInput(e.target.value)}
                placeholder="Optional X-Api-Key for LIVE staff/admin minting"
                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveGatewayKey}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
              >
                Save Key
              </button>
            </div>
          </div>
        </div>

        {/* Live HTTP Telemetry Log */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2 font-semibold text-white">
              <Activity className="h-4 w-4 text-emerald-400" />
              Live Client Request Telemetry (X-Cache, X-Request-ID, Latency)
            </div>
            <button
              type="button"
              onClick={clearTelemetry}
              className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          </div>
          <div className="max-h-56 overflow-x-auto overflow-y-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-1.5 pr-2">Method</th>
                  <th className="py-1.5 pr-2">Path</th>
                  <th className="py-1.5 pr-2">Status</th>
                  <th className="py-1.5 pr-2">X-Cache</th>
                  <th className="py-1.5 pr-2">Latency</th>
                  <th className="py-1.5 pr-2">RL Rem</th>
                  <th className="py-1.5">X-Request-ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {telemetry.events.slice(0, 20).map((ev) => (
                  <tr key={ev.id} className="text-slate-300">
                    <td className="py-1.5 pr-2 font-semibold text-cyan-300">{ev.method}</td>
                    <td className="max-w-[210px] truncate py-1.5 pr-2">{ev.path}</td>
                    <td
                      className={`py-1.5 pr-2 font-semibold ${
                        ev.status >= 400 ? "text-rose-300" : "text-emerald-300"
                      }`}
                    >
                      {ev.status}
                    </td>
                    <td className="py-1.5 pr-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          ev.xCache === "HIT"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : ev.xCache === "MISS"
                              ? "bg-amber-500/20 text-amber-300"
                              : "text-slate-500"
                        }`}
                      >
                        {ev.xCache}
                      </span>
                    </td>
                    <td className="py-1.5 pr-2 tabular-nums">{ev.latencyMs}ms</td>
                    <td className="py-1.5 pr-2 tabular-nums">{ev.rateLimitRemaining ?? "—"}</td>
                    <td className="max-w-[130px] truncate py-1.5 text-slate-400">{ev.xRequestId}</td>
                  </tr>
                ))}
                {telemetry.events.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-4 text-center text-slate-500">
                      No requests recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
