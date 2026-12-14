import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Crown,
  ShieldCheck,
  Sparkles
} from "lucide-react";
import ModalShell from "./ModalShell";
import { GoldButton, StatusPill, useToast } from "../ui/index.js";
import { getSaasPlans, onboardVenueSaas } from "../../services/api";

const FALLBACK_PLANS = [
  {
    tier: "starter",
    name: "Starter Hub",
    monthly_inr: 0,
    tag_quota: 25,
    api_quota_rpm: 60,
    features: [
      "Up to 25 Smart Shelf QR tags / mo",
      "Safe-Drop Hub map listing",
      "15s counter intake & photo privacy blur"
    ]
  },
  {
    tier: "pro",
    name: "Transit Hub Pro",
    monthly_inr: 2499,
    tag_quota: 500,
    api_quota_rpm: 300,
    features: [
      "Up to 500 Smart Shelf QR tags / mo",
      "Bulk multi-photo counter intake",
      "CSV audit log exports & dispute queue"
    ]
  },
  {
    tier: "enterprise",
    name: "Enterprise Airport",
    monthly_inr: 9999,
    tag_quota: 5000,
    api_quota_rpm: 1200,
    features: [
      "Unlimited terminals & multi-gate desks",
      "Custom SLA & dedicated recovery analytics",
      "Real-time Firestore & webhook sync"
    ]
  }
];

const VENUE_TYPES = [
  { id: "metro", label: "Metro / Transit Station" },
  { id: "railway", label: "Railway Terminal" },
  { id: "airport", label: "Airport Terminal" },
  { id: "campus", label: "University / Campus" },
  { id: "mall", label: "Mall / Commercial Hub" }
];

export default function PricingAndOnboardingModal({ open, onClose, onOnboarded }) {
  const toast = useToast();
  const [plans, setPlans] = useState(FALLBACK_PLANS);
  const [venueName, setVenueName] = useState("");
  const [city, setCity] = useState("Chennai");
  const [venueType, setVenueType] = useState("metro");
  const [planTier, setPlanTier] = useState("pro");
  const [contactEmail, setContactEmail] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [subscription, setSubscription] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setError("");
    getSaasPlans()
      .then((res) => {
        if (!cancelled && Array.isArray(res) && res.length > 0) {
          setPlans(res);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);

  const handleOnboard = async (e) => {
    e.preventDefault();
    setError("");
    if (venueName.trim().length < 2) {
      setError("Partner venue name must be at least 2 characters.");
      return;
    }
    if (city.trim().length < 2) {
      setError("City must be at least 2 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await onboardVenueSaas({
        venue_name: venueName.trim(),
        city: city.trim(),
        venue_type: venueType,
        plan_tier: planTier,
        contact_email: contactEmail.trim() || undefined
      });
      setSubscription(created);
      toast.success(
        "Partner Onboarded",
        `${created.venue_name} activated on ${created.plan_tier.toUpperCase()} plan.`
      );
      if (onOnboarded) onOnboarded(created);
    } catch (err) {
      const msg = err?.detail || err?.message || "Failed to onboard partner venue.";
      setError(msg);
      toast.error("Onboarding Failed", msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="FYNDER Plans & Partner Onboarding"
      subtitle="Transparent citizen recovery fees and B2B Safe-Drop hub subscriptions for transit, campuses, and venues."
      badge={
        <StatusPill tone="gold" size="xs" icon={Crown}>
          Commercial SaaS
        </StatusPill>
      }
      maxWidth="max-w-4xl"
    >
      <div className="space-y-5">
        {/* B2C Citizen Terms Banner */}
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--accent-emerald)]" />
            <div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                For Citizens: Free to post &middot; 15% Escrow Fee only on successful recovery
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                85% of every voluntary reward goes directly to the finder upon Pickup QR confirmation, with an
                automatic 100% refund after 14 days if unclaimed.
              </p>
            </div>
          </div>
          <StatusPill tone="emerald" size="xs">
            Citizen Free
          </StatusPill>
        </div>

        {/* 3 B2B Venue SaaS Tier Cards */}
        <div className="grid gap-3 md:grid-cols-3">
          {plans.map((plan) => {
            const selected = planTier === plan.tier;
            const isPopular = plan.tier === "pro";
            return (
              <button
                key={plan.tier}
                type="button"
                onClick={() => setPlanTier(plan.tier)}
                className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                  selected
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] shadow-sm ring-1 ring-[var(--accent-primary)]/30"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 hover:border-[var(--accent-primary)]/40"
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[var(--text-primary)]">{plan.name}</span>
                    {isPopular ? (
                      <StatusPill tone="gold" size="xs">
                        Popular
                      </StatusPill>
                    ) : (
                      <StatusPill tone={selected ? "info" : "neutral"} size="xs">
                        {plan.tier}
                      </StatusPill>
                    )}
                  </div>
                  <div className="font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                    ₹{Number(plan.monthly_inr).toLocaleString("en-IN")}
                    <span className="font-sans text-xs font-normal text-[var(--text-muted)]"> / mo</span>
                  </div>
                  <div className="text-[11px] font-medium text-[var(--accent-mint)]">
                    {plan.tag_quota >= 5000 ? "Unlimited / High-Volume Tags" : `${plan.tag_quota} QR tags / mo`}
                    {plan.api_quota_rpm ? ` • ${plan.api_quota_rpm} rpm API` : ""}
                  </div>
                  <ul className="space-y-1 pt-1 text-[11px] text-[var(--text-secondary)]">
                    {(plan.features || []).map((feat) => (
                      <li key={feat} className="flex items-start gap-1.5">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-emerald)]" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-3 pt-2 text-[11px] font-semibold text-[var(--accent-primary)]">
                  {selected ? "Selected for onboarding" : "Click to select plan"}
                </div>
              </button>
            );
          })}
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        {subscription ? (
          <div className="space-y-3 rounded-2xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--accent-mint)]">
                <CheckCircle2 className="h-5 w-5" />
                Partner Venue Subscription Activated
              </div>
              <StatusPill tone="emerald" size="xs">
                {subscription.status}
              </StatusPill>
            </div>
            <div className="grid gap-2 sm:grid-cols-4">
              <div>
                <div className="text-[var(--text-muted)]">Venue</div>
                <div className="font-semibold text-[var(--text-primary)]">{subscription.venue_name}</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Plan Tier</div>
                <div className="font-semibold uppercase text-[var(--accent-primary)]">
                  {subscription.plan_tier} (₹{Number(subscription.monthly_inr).toLocaleString("en-IN")}/mo)
                </div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Venue ID</div>
                <div className="font-mono text-[var(--text-primary)]">{subscription.venue_id}</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Subscription Ref</div>
                <div className="font-mono text-[var(--text-primary)]">
                  {subscription.billing_ref || subscription.id}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <GoldButton
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSubscription(null);
                  setVenueName("");
                }}
              >
                Onboard Another Hub
              </GoldButton>
              <GoldButton type="button" variant="primary" size="sm" onClick={onClose}>
                Done
              </GoldButton>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleOnboard}
            className="space-y-3.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-4"
          >
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
              <Building2 className="h-4 w-4 text-[var(--accent-primary)]" />
              Partner Onboarding
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Venue / Hub Name *</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={160}
                  value={venueName}
                  onChange={(e) => setVenueName(e.target.value)}
                  placeholder="e.g. Kempegowda Terminal 2 Desk"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">City *</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Chennai / Bengaluru"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Venue Type</span>
                <select
                  value={venueType}
                  onChange={(e) => setVenueType(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  {VENUE_TYPES.map((vt) => (
                    <option key={vt.id} value={vt.id}>
                      {vt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Selected Plan Tier</span>
                <select
                  value={planTier}
                  onChange={(e) => setPlanTier(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  <option value="starter">Starter (₹0/mo)</option>
                  <option value="pro">Transit Hub Pro (₹2,499/mo)</option>
                  <option value="enterprise">Enterprise Airport (₹9,999/mo)</option>
                </select>
              </label>

              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Operations Contact Email
                </span>
                <input
                  type="email"
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="lostandfound@partner-hub.in"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent-gold)]" />
                Instant Safe-Drop activation &amp; shelf QR provisioning
              </span>
              <div className="flex gap-2">
                <GoldButton type="button" variant="ghost" size="sm" onClick={onClose}>
                  Cancel
                </GoldButton>
                <GoldButton type="submit" variant="primary" size="sm" loading={submitting}>
                  {submitting ? "Activating Partner..." : "Activate Partner Subscription"}
                </GoldButton>
              </div>
            </div>
          </form>
        )}
      </div>
    </ModalShell>
  );
}
