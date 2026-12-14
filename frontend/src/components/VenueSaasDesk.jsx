import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  Coins,
  Crown,
  Download,
  Layers,
  Loader2,
  Printer,
  QrCode,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Upload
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
import {
  CATEGORIES,
  VENUES,
  fetchDisputes,
  getPlatformRevenue,
  getVenueAnalytics,
  getVenueExportCsvUrl,
  resolveDispute,
  switchPersona,
  venueIntake
} from "../services/api";
import { DeterministicQrSvg } from "../utils/qrMatrix";
import PricingAndOnboardingModal from "./modals/PricingAndOnboardingModal";
import { StatusPill, useTheme, useToast } from "./ui/index.js";

const STAFF_PRESET_FOR_VENUE = {
  "venue-cmrl-central": "staff_cmrl",
  "venue-mas-railway": "staff_mas",
  "venue-iitm-campus": "staff_iitm",
  "venue-express-ave": "staff_express"
};

const RACK_PREFIXES = ["A", "B", "C", "D"];
const SHELF_SLOTS = [1, 2, 3, 4, 5, 6];

export default function VenueSaasDesk({ auth, onOpenIntakeModal, onOpenPricing }) {
  const toast = useToast();
  const { theme } = useTheme();

  const [selectedVenueId, setSelectedVenueId] = useState("venue-cmrl-central");
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(false);
  const [rbacError, setRbacError] = useState(null);
  const [revenue, setRevenue] = useState(null);
  const [localPricingOpen, setLocalPricingOpen] = useState(false);
  const [activeTier, setActiveTier] = useState("pro");

  // Printable Shelf Tag QR Sheet state
  const [rackPrefix, setRackPrefix] = useState("A");

  // Multi-Photo Bulk Intake Queue state
  const [bulkZone, setBulkZone] = useState("SHELF-A1 — Concourse Desk");
  const [bulkCategory, setBulkCategory] = useState("bag");
  const [bulkQueue, setBulkQueue] = useState([]);
  const [bulkUploading, setBulkUploading] = useState(false);

  // Disputes Queue state
  const [disputes, setDisputes] = useState([]);
  const [disputesLoading, setDisputesLoading] = useState(false);
  const [disputesError, setDisputesError] = useState("");
  const [moderatorNotes, setModeratorNotes] = useState({});
  const [resolvingId, setResolvingId] = useState("");

  const canModerate = auth?.user?.role === "venue_staff" || auth?.user?.role === "admin";
  const tenantMatches =
    auth?.user?.role === "admin" || !auth?.user?.venue_id || auth?.user?.venue_id === selectedVenueId;

  const selectedVenue = useMemo(
    () => VENUES.find((v) => v.id === selectedVenueId) || VENUES[0],
    [selectedVenueId]
  );

  const shelfLabels = useMemo(() => {
    const cleanPrefix = (rackPrefix || "A").replace(/[^A-Za-z0-9]/g, "").toUpperCase() || "A";
    return SHELF_SLOTS.map((slot) => {
      const code = `SHELF-${cleanPrefix}${slot}`;
      return {
        code,
        qrValue: `FYNDER:${selectedVenueId}:${code}`
      };
    });
  }, [rackPrefix, selectedVenueId]);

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

  const loadDisputes = useCallback(async () => {
    setDisputesLoading(true);
    setDisputesError("");
    try {
      const list = await fetchDisputes();
      setDisputes(Array.isArray(list) ? list : []);
    } catch (err) {
      setDisputesError(err?.detail || err?.message || "Failed to load disputes queue.");
    } finally {
      setDisputesLoading(false);
    }
  }, []);

  const loadRevenue = useCallback(async () => {
    try {
      const rev = await getPlatformRevenue();
      setRevenue(rev);
    } catch {
      // Optional SaaS revenue endpoint may be unavailable during partial backend startup
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
    loadDisputes();
    loadRevenue();
  }, [loadAnalytics, loadDisputes, loadRevenue, auth?.user?.role, auth?.user?.venue_id, auth?.accessToken]);

  const handleResolveDispute = async (disputeId, status) => {
    setResolvingId(disputeId);
    setDisputesError("");
    try {
      const notes = (moderatorNotes[disputeId] || "").trim();
      const updated = await resolveDispute(disputeId, {
        status,
        moderator_notes: notes
      });
      setDisputes((prev) => prev.map((d) => (d.id === disputeId ? updated : d)));
      toast.success("Dispute Resolved", `${disputeId} marked ${status}.`);
    } catch (err) {
      setDisputesError(err?.detail || err?.message || "Failed to resolve dispute.");
    } finally {
      setResolvingId("");
    }
  };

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

  const handleBulkFilesSelected = (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const added = files.map((file, idx) => ({
      id: `bulk-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      file,
      name: file.name,
      sizeKb: Math.max(1, Math.round(file.size / 1024)),
      status: "queued",
      intakeId: "",
      foundPostId: "",
      antiTheftFlagged: false,
      error: ""
    }));
    setBulkQueue((prev) => [...prev, ...added]);
    e.target.value = "";
  };

  const handleRemoveBulkItem = (id) => {
    if (bulkUploading) return;
    setBulkQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearCompletedBulk = () => {
    if (bulkUploading) return;
    setBulkQueue((prev) => prev.filter((item) => item.status !== "done"));
  };

  const handleStartBulkUpload = async () => {
    const pending = bulkQueue.filter((item) => item.status === "queued" || item.status === "error");
    if (pending.length === 0 || bulkUploading) return;

    setBulkUploading(true);
    let successCount = 0;
    let failCount = 0;

    for (const item of pending) {
      setBulkQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: "uploading", error: "" } : q))
      );

      const fd = new FormData();
      fd.append("venue_id", selectedVenueId);
      fd.append("station_bay", bulkZone.trim() || selectedVenue.name);
      fd.append("category", bulkCategory);
      fd.append("exterior_photo", item.file);

      try {
        const res = await venueIntake(fd);
        successCount += 1;
        setBulkQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: "done",
                  intakeId: res.intake_id || "",
                  foundPostId: res.found_post?.id || "",
                  antiTheftFlagged: Boolean(res.anti_theft_flagged),
                  error: ""
                }
              : q
          )
        );
      } catch (err) {
        failCount += 1;
        const msg = err?.detail || err?.message || "Bulk intake upload failed.";
        setBulkQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: "error", error: msg } : q))
        );
      }
    }

    setBulkUploading(false);
    if (successCount > 0) {
      loadAnalytics();
    }

    if (failCount === 0 && successCount > 0) {
      toast.success(
        "Bulk Intake Complete",
        `Uploaded ${successCount} item${successCount === 1 ? "" : "s"} to ${selectedVenue.name}.`
      );
    } else if (failCount > 0) {
      toast.warning(
        "Bulk Intake Finished With Errors",
        `${successCount} succeeded, ${failCount} failed.`
      );
    }
  };

  const bulkStats = useMemo(() => {
    const total = bulkQueue.length;
    const done = bulkQueue.filter((i) => i.status === "done").length;
    const failed = bulkQueue.filter((i) => i.status === "error").length;
    const pending = bulkQueue.filter((i) => i.status === "queued" || i.status === "error").length;
    const processed = done + failed;
    const pct = total > 0 ? Math.round((processed / total) * 100) : 0;
    return { total, done, failed, pending, processed, pct };
  }, [bulkQueue]);

  const isDark = theme === "dark";

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-5 shadow-[var(--shadow-card)] lg:flex-row lg:items-center print:hidden">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--accent-primary-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]">
              <Building2 className="h-3.5 w-3.5" />
              Transit &amp; Campus Partner Desk
            </div>
            <StatusPill tone="gold" size="xs" icon={Crown}>
              {activeTier.toUpperCase()} Plan
            </StatusPill>
          </div>
          <h2 className="mt-1 font-display text-lg font-bold text-[var(--text-primary)]">
            Venue Desk &amp; Recovery Analytics
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Staff portal for counter intake, shelf QR labels, dispute review, and recovery tracking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedVenueId}
            onChange={(e) => setSelectedVenueId(e.target.value)}
            aria-label="Select Transit or Campus Venue"
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
          >
            {VENUES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              if (onOpenPricing) {
                onOpenPricing();
              } else {
                setLocalPricingOpen(true);
              }
            }}
            className="flex items-center gap-1.5 rounded-xl border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-3 py-2 text-xs font-semibold text-[var(--accent-gold)] transition hover:brightness-95"
          >
            <Crown className="h-3.5 w-3.5" />
            Open Plans &amp; Partner Onboarding
          </button>

          <button
            type="button"
            onClick={() => {
              loadAnalytics();
              loadRevenue();
            }}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-primary)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>

          <a
            href={getVenueExportCsvUrl(selectedVenueId)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] px-3 py-2 text-xs font-medium text-[var(--accent-mint)] transition hover:brightness-95"
          >
            <Download className="h-3.5 w-3.5" />
            Export Audit CSV
          </a>

          <button
            type="button"
            onClick={() => onOpenIntakeModal(selectedVenueId)}
            className="flex items-center gap-1.5 rounded-xl bg-[var(--accent-primary)] px-4 py-2 text-xs font-semibold text-[var(--text-inverse)] shadow-sm transition hover:bg-[var(--accent-primary-hover)]"
          >
            <Camera className="h-4 w-4" />
            15s Counter Intake
          </button>
        </div>
      </div>

      {/* Platform Revenue & Commercial SaaS Summary */}
      {revenue && (
        <div className="grid gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-4 shadow-[var(--shadow-card)] sm:grid-cols-3 print:hidden">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">B2B SaaS MRR</div>
            <div className="mt-1 font-mono text-lg font-bold text-[var(--accent-primary)] tabular-nums">
              ₹{Number(revenue.monthly_saas_mrr_inr).toLocaleString("en-IN")}
              <span className="font-sans text-xs font-normal text-[var(--text-muted)]"> / mo</span>
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              {revenue.active_subscriptions_count} active partner subscription
              {revenue.active_subscriptions_count === 1 ? "" : "s"}
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">B2C 15% Escrow Commission</div>
            <div className="mt-1 font-mono text-lg font-bold text-[var(--accent-gold)] tabular-nums">
              ₹{Number(revenue.platform_commission_inr).toLocaleString("en-IN")}
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              From ₹{Number(revenue.total_escrow_volume_inr).toLocaleString("en-IN")} released rewards
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3">
            <div className="text-[11px] font-medium text-[var(--text-muted)]">Safe-Drop Partner Network</div>
            <div className="mt-1 font-mono text-lg font-bold text-[var(--accent-mint)] tabular-nums">
              {revenue.active_safe_drop_venues} Safe-Drop Hubs
            </div>
            <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              {revenue.total_recovered_items} verified recoveries network-wide
            </div>
          </div>
        </div>
      )}

      {/* Staff Access Notice when Citizen or Wrong Venue */}
      {rbacError && (
        <div className="rounded-2xl border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] p-5 print:hidden">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent-gold)]" />
              <div className="space-y-1 text-xs">
                <div className="font-semibold text-[var(--accent-gold)]">
                  Staff Access Required (HTTP {rbacError.status || 403})
                </div>
                <p className="text-[var(--text-primary)]">{rbacError.detail}</p>
                <p className="text-[var(--text-secondary)]">
                  Current account: <strong>{auth?.user?.display_alias}</strong> (
                  <code className="font-mono">{auth?.user?.role}</code>). Switch to Venue Staff for this hub or Ops
                  Admin to view analytics.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleQuickStaffSwitch("staff")}
                className="rounded-xl bg-[var(--accent-gold)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--accent-gold-hover)]"
              >
                Switch to Venue Staff
              </button>
              <button
                type="button"
                onClick={() => handleQuickStaffSwitch("admin")}
                className="rounded-xl border border-[var(--border-gold)] bg-[var(--bg-surface-1)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-gold)] hover:bg-[var(--bg-surface-2)]"
              >
                Switch to Ops Admin
              </button>
            </div>
          </div>
        </div>
      )}

      {/* KPI Cards + Recharts */}
      {analytics && (
        <div className="space-y-6 print:hidden">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-4 shadow-[var(--shadow-card)]">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Monthly Recovered</span>
                <TrendingUp className="h-4 w-4 text-[var(--accent-emerald)]" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                {analytics.monthly_recovered_count}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Total Found Logged: {analytics.total_found_items}
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-4 shadow-[var(--shadow-card)]">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Protected Reward Volume</span>
                <Coins className="h-4 w-4 text-[var(--accent-gold)]" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-[var(--accent-gold)] tabular-nums">
                ₹{Number(analytics.bounty_volume_inr).toLocaleString("en-IN")}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Active Claims: {analytics.active_claims}
              </div>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-4 shadow-[var(--shadow-card)]">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Flagged Items</span>
                <AlertTriangle className="h-4 w-4 text-rose-500" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                {analytics.fraud_alerts_count}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">Needs staff review</div>
            </div>

            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-4 shadow-[var(--shadow-card)]">
              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Venue API Limit</span>
                <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)]" />
              </div>
              <div className="mt-1.5 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                {analytics.api_quota_rpm} rpm
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                {analytics.venue_name} ({analytics.venue_type})
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-5 shadow-[var(--shadow-card)]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                <Activity className="h-4 w-4 text-[var(--accent-primary)]" />
                Daily Intakes vs Verified Recoveries — {analytics.venue_name}
              </div>
              <span className="text-[11px] text-[var(--text-muted)]">Live Counter Metrics</span>
            </div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.daily_series || []} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "#1E293B" : "#E2E8F0"} />
                  <XAxis dataKey="day" stroke={isDark ? "#94A3B8" : "#64748B"} fontSize={12} />
                  <YAxis stroke={isDark ? "#94A3B8" : "#64748B"} fontSize={12} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? "#111C2E" : "#FFFFFF",
                      borderColor: isDark ? "#334155" : "#CBD5E1",
                      borderRadius: "0.75rem",
                      fontSize: "12px",
                      color: isDark ? "#F1F5F9" : "#1E293B"
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar
                    dataKey="intakes"
                    name="15s Counter Intakes"
                    fill={isDark ? "#38BDF8" : "#1E3A5F"}
                    radius={[6, 6, 0, 0]}
                  />
                  <Bar
                    dataKey="recovered"
                    name="Recovered via Pickup QR"
                    fill={isDark ? "#14B8A6" : "#0D9488"}
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Operations Grid: Printable Shelf QR Sheet + Multi-Photo Bulk Intake Queue */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Shelf Tag QR Sheet */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-5 shadow-[var(--shadow-card)] print:fixed print:inset-0 print:z-[999] print:overflow-visible print:rounded-none print:border-0 print:bg-white print:p-6 print:text-black">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:mb-4">
            <div>
              <div className="flex items-center gap-2">
                <QrCode className="h-4 w-4 text-[var(--accent-primary)] print:text-black" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)] print:text-black">
                  Shelf Tag QR Sheet
                </h3>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)] print:text-slate-600">
                {selectedVenue.name} ({selectedVenueId}) &bull;{" "}
                <span className="font-mono">
                  {shelfLabels[0]?.code}..{shelfLabels[shelfLabels.length - 1]?.code}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <div className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-1">
                {RACK_PREFIXES.map((prefix) => (
                  <button
                    key={prefix}
                    type="button"
                    onClick={() => setRackPrefix(prefix)}
                    className={`rounded-lg px-2 py-1 font-mono text-[11px] font-semibold transition ${
                      rackPrefix === prefix
                        ? "bg-[var(--accent-primary)] text-[var(--text-inverse)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Rack {prefix}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1.5 rounded-xl border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-gold)] transition hover:brightness-95"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Shelf Sheet
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-3 print:gap-4">
            {shelfLabels.map((shelf) => (
              <div
                key={shelf.code}
                className="flex flex-col items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3 text-center print:border-slate-300 print:bg-white"
              >
                <DeterministicQrSvg
                  value={shelf.qrValue}
                  size={88}
                  label={`Shelf QR ${shelf.code} for ${selectedVenue.name}`}
                  className="border border-slate-200"
                />
                <div className="mt-2 font-mono text-xs font-bold tracking-wide text-[var(--accent-primary)] print:text-black">
                  {shelf.code}
                </div>
                <div className="mt-0.5 line-clamp-1 text-[10px] text-[var(--text-secondary)] print:text-slate-700">
                  {selectedVenue.name}
                </div>
                <div className="text-[9px] uppercase tracking-wider text-[var(--text-muted)] print:text-slate-500">
                  Private Shelf Tag
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Bulk Photo Intake Queue */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-5 shadow-[var(--shadow-card)] print:hidden">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[var(--accent-emerald)]" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Bulk Photo Intake</h3>
            </div>
            <StatusPill tone={canModerate && tenantMatches ? "emerald" : "gold"} size="xs">
              {canModerate && tenantMatches ? "Staff Ready" : "Staff Access Needed"}
            </StatusPill>
          </div>

          <p className="mb-3 text-xs text-[var(--text-secondary)]">
            Select multiple lost &amp; found counter photos and upload them sequentially with automatic privacy
            blurring.
          </p>

          {(!canModerate || !tenantMatches) && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-3 py-2 text-[11px] text-[var(--text-primary)]">
              <span>
                Active role <code className="font-mono">{auth?.user?.role || "citizen"}</code> cannot upload to{" "}
                <code className="font-mono">{selectedVenueId}</code>.
              </span>
              <button
                type="button"
                onClick={() => handleQuickStaffSwitch("staff")}
                className="rounded-lg bg-[var(--accent-gold)] px-2.5 py-1 text-[11px] font-semibold text-white"
              >
                Switch to Venue Staff
              </button>
            </div>
          )}

          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">Shelf / Zone Label *</span>
              <input
                type="text"
                value={bulkZone}
                onChange={(e) => setBulkZone(e.target.value)}
                placeholder="SHELF-A1 — Concourse Desk"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-secondary)]">Batch Category</span>
              <select
                value={bulkCategory}
                onChange={(e) => setBulkCategory(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="mt-3 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[var(--accent-primary)]/40 bg-[var(--bg-surface-2)]/60 p-4 text-center transition hover:border-[var(--accent-primary)] hover:bg-[var(--bg-surface-2)]">
            <Upload className="mb-1 h-5 w-5 text-[var(--accent-primary)]" />
            <span className="text-xs font-semibold text-[var(--text-primary)]">Select Multiple Item Photos</span>
            <span className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Queue JPEG, PNG, or WEBP photos for sequential upload
            </span>
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={bulkUploading}
              onChange={handleBulkFilesSelected}
              className="sr-only"
            />
          </label>

          {bulkQueue.length > 0 && (
            <div className="mt-3 space-y-2.5">
              {/* Overall progress bar */}
              <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-[11px]">
                <div className="flex items-center justify-between text-[var(--text-secondary)]">
                  <span>
                    Queue Progress: <strong className="text-[var(--text-primary)]">{bulkStats.done}</strong> /{" "}
                    {bulkStats.total} uploaded
                    {bulkStats.failed > 0 ? ` (${bulkStats.failed} failed)` : ""}
                  </span>
                  <span className="font-mono text-[var(--accent-primary)] tabular-nums">{bulkStats.pct}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-surface-1)]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[var(--accent-emerald)] to-[var(--accent-primary)] transition-all"
                    style={{ width: `${bulkStats.pct}%` }}
                  />
                </div>
              </div>

              {/* Per-item queue */}
              <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                {bulkQueue.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-[var(--text-primary)]">{item.name}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {item.sizeKb} KB
                        {item.foundPostId ? (
                          <>
                            {" "}
                            &bull; Post <span className="font-mono">{item.foundPostId}</span>
                          </>
                        ) : null}
                        {item.error ? ` • ${item.error}` : ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {item.status === "queued" && (
                        <StatusPill tone="neutral" size="xs">
                          Queued
                        </StatusPill>
                      )}
                      {item.status === "uploading" && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[var(--accent-gold)]">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          Uploading
                        </span>
                      )}
                      {item.status === "done" && (
                        <StatusPill tone={item.antiTheftFlagged ? "danger" : "emerald"} size="xs">
                          {item.antiTheftFlagged ? "Flagged" : "Logged"}
                        </StatusPill>
                      )}
                      {item.status === "error" && (
                        <StatusPill tone="danger" size="xs">
                          Failed
                        </StatusPill>
                      )}
                      {!bulkUploading && item.status !== "uploading" && (
                        <button
                          type="button"
                          onClick={() => handleRemoveBulkItem(item.id)}
                          aria-label={`Remove ${item.name} from queue`}
                          className="rounded-lg p-1 text-[var(--text-muted)] transition hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={bulkUploading || bulkStats.done === 0}
                  onClick={handleClearCompletedBulk}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  Clear Completed
                </button>
                <button
                  type="button"
                  disabled={
                    bulkUploading || bulkStats.pending === 0 || !canModerate || !tenantMatches
                  }
                  onClick={handleStartBulkUpload}
                  className="flex items-center gap-1.5 rounded-xl bg-[var(--accent-emerald)] px-3.5 py-2 text-xs font-semibold text-white transition hover:brightness-105 disabled:opacity-50"
                >
                  {bulkUploading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Uploading Sequentially...
                    </>
                  ) : (
                    <>
                      <Upload className="h-3.5 w-3.5" />
                      Upload {bulkStats.pending} Queued Photo{bulkStats.pending === 1 ? "" : "s"}
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Compact Disputes Queue Panel */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-5 shadow-[var(--shadow-card)] print:hidden">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-[var(--accent-gold)]" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Disputes Queue</h3>
            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
              {disputes.filter((d) => d.status === "open").length} open
            </span>
          </div>
          <button
            type="button"
            onClick={loadDisputes}
            disabled={disputesLoading}
            className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className={`h-3 w-3 ${disputesLoading ? "animate-spin" : ""}`} />
            Sync
          </button>
        </div>

        {disputesError && (
          <div className="mb-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {disputesError}
          </div>
        )}

        {disputes.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-4 text-xs text-[var(--text-secondary)]">
            <CheckCircle2 className="h-4 w-4 text-[var(--accent-emerald)]" />
            No disputes in the queue. All reward handovers are clean.
          </div>
        ) : (
          <div className="space-y-2.5">
            {disputes.map((d) => {
              const isOpen = d.status === "open";
              return (
                <div
                  key={d.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[var(--text-primary)]">{d.id}</span>
                      <span className="text-[var(--text-muted)]">
                        Claim: <span className="font-mono">{d.claim_id}</span>
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          isOpen
                            ? "border-[var(--border-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]"
                            : "border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] text-[var(--accent-mint)]"
                        }`}
                      >
                        {d.status}
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {d.created_at ? new Date(d.created_at).toLocaleString() : ""}
                    </span>
                  </div>

                  <p className="mt-1.5 text-[var(--text-secondary)]">{d.reason}</p>

                  {d.moderator_notes && !isOpen && (
                    <div className="mt-1.5 rounded-lg bg-[var(--bg-surface-1)] px-2.5 py-1.5 text-[11px] text-[var(--text-muted)]">
                      Staff note: <span className="text-[var(--text-primary)]">{d.moderator_notes}</span>
                    </div>
                  )}

                  {isOpen && canModerate && (
                    <div className="mt-3 flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-2.5 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={moderatorNotes[d.id] || ""}
                        onChange={(e) =>
                          setModeratorNotes((prev) => ({ ...prev, [d.id]: e.target.value }))
                        }
                        placeholder="Staff notes (optional)"
                        className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={resolvingId === d.id}
                          onClick={() => handleResolveDispute(d.id, "resolved_release")}
                          className="rounded-lg bg-[var(--accent-emerald)] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:brightness-105 disabled:opacity-50"
                        >
                          Release
                        </button>
                        <button
                          type="button"
                          disabled={resolvingId === d.id}
                          onClick={() => handleResolveDispute(d.id, "resolved_refund")}
                          className="rounded-lg bg-[var(--accent-gold)] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[var(--accent-gold-hover)] disabled:opacity-50"
                        >
                          Refund
                        </button>
                        <button
                          type="button"
                          disabled={resolvingId === d.id}
                          onClick={() => handleResolveDispute(d.id, "dismissed")}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {!onOpenPricing && (
        <PricingAndOnboardingModal
          open={localPricingOpen}
          onClose={() => setLocalPricingOpen(false)}
          onOnboarded={(sub) => {
            if (sub?.plan_tier) setActiveTier(sub.plan_tier);
            loadRevenue();
          }}
        />
      )}
    </div>
  );
}
