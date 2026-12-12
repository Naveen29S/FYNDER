import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Building2,
  Camera,
  Coins,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingUp
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { VENUES, getVenueAnalytics, switchPersona } from "../services/api";

const STAFF_PRESET_FOR_VENUE = {
  "venue-cmrl-central": "staff_cmrl",
  "venue-mas-railway": "staff_mas",
  "venue-iitm-campus": "staff_iitm",
  "venue-express-ave": "staff_express"
};

export default function VenueSaasDesk({ auth, onOpenIntakeModal }) {
  const [selectedVenueId, setSelectedVenueId] = useState("venue-cmrl-central");
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(false);
  const [rbacError, setRbacError] = useState(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setRbacError(null);
    try {
      const data = await getVenueAnalytics(selectedVenueId);
      setAnalytics(data);
    } catch (err) {
      setAnalytics(null);
      setRbacError({
        status: err?.status || 0,
        detail: err?.detail || err?.message || "Failed to load venue analytics."
      });
    } finally {
      setLoading(false);
    }
  }, [selectedVenueId]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics, auth?.user?.role, auth?.user?.venue_id, auth?.accessToken]);

  const handleQuickStaffSwitch = async (roleType = "staff") => {
    try {
      const presetKey =
        roleType === "admin" ? "admin_fynder" : STAFF_PRESET_FOR_VENUE[selectedVenueId] || "staff_cmrl";
      await switchPersona(presetKey);
    } catch (err) {
      setRbacError({
        status: err?.status || 401,
        detail: err?.detail || err?.message || "Failed to authenticate staff token."
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 lg:flex-row lg:items-center">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
            <Building2 className="h-3.5 w-3.5" />
            Multi-Tenant B2B Transit &amp; Campus Portal
          </div>
          <h2 className="mt-1 text-lg font-bold text-white">Venue SaaS Counter &amp; Recovery Analytics</h2>
          <p className="text-xs text-slate-400">
            Protected by API Gateway RBAC &amp; per-venue quotas. Cached analytics (60s TTL) auto-invalidate on
            every 15s intake or escrow settlement.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedVenueId}
            onChange={(e) => setSelectedVenueId(e.target.value)}
            aria-label="Select Transit or Campus Venue"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
          >
            {VENUES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={loadAnalytics}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 hover:border-cyan-500/50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => onOpenIntakeModal(selectedVenueId)}
            className="flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 hover:bg-indigo-400"
          >
            <Camera className="h-4 w-4" />
            15s Counter Intake
          </button>
        </div>
      </div>

      {/* RBAC Gate Notice when Citizen or Wrong Tenant */}
      {rbacError && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div className="space-y-1 text-xs">
                <div className="font-semibold text-amber-200">
                  API Gateway RBAC Enforced (HTTP {rbacError.status || 403})
                </div>
                <p className="text-amber-100/80">{rbacError.detail}</p>
                <p className="text-slate-300">
                  Current persona: <code>{auth?.user?.display_alias}</code> (<code>{auth?.user?.role}</code>).
                  Switch to Venue Staff for this tenant or Ops Admin to inspect KPIs.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleQuickStaffSwitch("staff")}
                className="rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                Switch to Venue Staff
              </button>
              <button
                type="button"
                onClick={() => handleQuickStaffSwitch("admin")}
                className="rounded-lg border border-amber-500/50 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-amber-200 hover:bg-slate-800"
              >
                Switch to Ops Admin
              </button>
            </div>
          </div>
        </div>
      )}

      {/* KPI Cards + Recharts */}
      {analytics && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Monthly Recovered</span>
                <TrendingUp className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                {analytics.monthly_recovered_count}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                Total Found Logged: {analytics.total_found_items}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Escrow Bounty Volume</span>
                <Coins className="h-4 w-4 text-cyan-400" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-cyan-300 tabular-nums">
                ₹{Number(analytics.bounty_volume_inr).toLocaleString("en-IN")}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                Active Claims: {analytics.active_claims}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Anti-Theft / CEIR Alerts</span>
                <AlertTriangle className="h-4 w-4 text-rose-400" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-rose-300 tabular-nums">
                {analytics.fraud_alerts_count}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">Auto-flagged via CEIR / intake</div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Tenant API Quota</span>
                <ShieldCheck className="h-4 w-4 text-indigo-400" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-white tabular-nums">
                {analytics.api_quota_rpm} rpm
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {analytics.venue_name} ({analytics.venue_type})
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Activity className="h-4 w-4 text-cyan-400" />
                Daily Intakes vs Verified Recoveries — {analytics.venue_name}
              </div>
              <span className="text-[11px] text-slate-400">Powered by Recharts + Redis/TTL Cache</span>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.daily_series || []} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="day" stroke="#94a3b8" fontSize={12} />
                  <YAxis stroke="#94a3b8" fontSize={12} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0f172a",
                      borderColor: "#334155",
                      borderRadius: "0.75rem",
                      fontSize: "12px",
                      color: "#f8fafc"
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar dataKey="intakes" name="15s Counter Intakes" fill="#06b6d4" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="recovered" name="Recovered via Dual-QR" fill="#10b981" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
