import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Coins,
  Lock,
  ShieldCheck,
  Sparkles,
  Upload
} from "lucide-react";
import ModalShell from "./ModalShell";
import GoogleMapLocationPicker from "../maps/GoogleMapLocationPicker";
import { CATEGORIES, createLostPost } from "../../services/api";
import { GlassCard, GoldButton, StatusPill, useToast } from "../ui/index.js";

function defaultLocalDatetime(hoursAgo = 2) {
  const dt = new Date(Date.now() - hoursAgo * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

const WIZARD_STEPS = [
  { id: 1, label: "1. Item Details" },
  { id: 2, label: "2. Ownership Proofs" },
  { id: 3, label: "3. Protected Reward" },
  { id: 4, label: "4. Review & Post" }
];

export default function LostAlertModal({ open, onClose, auth, smartTags = [], onCreated }) {
  const toast = useToast();
  const [step, setStep] = useState(1);

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("phone");
  const [description, setDescription] = useState("");
  const [lostLocation, setLostLocation] = useState("");
  const [lostAt, setLostAt] = useState(() => defaultLocalDatetime(2));
  const [rewardInr, setRewardInr] = useState("1500");
  const [escrowMode, setEscrowMode] = useState("upi_escrow");

  // Quick Match optional proofs
  const [lockscreenOtp, setLockscreenOtp] = useState("");
  const [serialOrImei, setSerialOrImei] = useState("");
  const [idLast4, setIdLast4] = useState("");
  const [idHolderName, setIdHolderName] = useState("");
  const [smartTagId, setSmartTagId] = useState("");

  // Detail Check optional proofs
  const [declaredContents, setDeclaredContents] = useState("");
  const [travelProofText, setTravelProofText] = useState("");
  const [receiptText, setReceiptText] = useState("");
  const [priorPhotoFile, setPriorPhotoFile] = useState(null);
  const [travelProofFile, setTravelProofFile] = useState(null);
  const [receiptFile, setReceiptFile] = useState(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const split = useMemo(() => {
    const amt = Math.max(0, Number(rewardInr) || 0);
    const fee = Math.round(amt * 0.15 * 100) / 100;
    const finder = Math.round((amt - fee) * 100) / 100;
    return { amt, finder, fee };
  }, [rewardInr]);

  const attachedProofsSummary = useMemo(() => {
    const items = [];
    if (lockscreenOtp.trim()) items.push(`Lockscreen Code (${lockscreenOtp.trim()})`);
    if (serialOrImei.trim()) items.push("Serial / IMEI (Private Hash)");
    if (idLast4.trim()) items.push(`ID Last-4 (${idLast4.trim()})`);
    if (idHolderName.trim()) items.push(`ID Holder (${idHolderName.trim()})`);
    if (smartTagId.trim()) items.push(`Smart Tag (${smartTagId.trim()})`);
    if (declaredContents.trim()) items.push("Inside Contents Listed");
    if (travelProofText.trim()) items.push("Travel Ticket Text");
    if (receiptText.trim()) items.push("Purchase Receipt Text");
    if (priorPhotoFile) items.push(`Prior Photo (${priorPhotoFile.name})`);
    if (travelProofFile) items.push(`Travel File (${travelProofFile.name})`);
    if (receiptFile) items.push(`Receipt File (${receiptFile.name})`);
    return items;
  }, [
    lockscreenOtp,
    serialOrImei,
    idLast4,
    idHolderName,
    smartTagId,
    declaredContents,
    travelProofText,
    receiptText,
    priorPhotoFile,
    travelProofFile,
    receiptFile
  ]);

  const handleGenerateOtp = () => {
    const num = Math.floor(1000 + Math.random() * 9000);
    setLockscreenOtp(`FYN-${num}`);
  };

  const resetForm = () => {
    setStep(1);
    setTitle("");
    setDescription("");
    setLostLocation("");
    setLostAt(defaultLocalDatetime(2));
    setRewardInr("1500");
    setLockscreenOtp("");
    setSerialOrImei("");
    setIdLast4("");
    setIdHolderName("");
    setSmartTagId("");
    setDeclaredContents("");
    setTravelProofText("");
    setReceiptText("");
    setPriorPhotoFile(null);
    setTravelProofFile(null);
    setReceiptFile(null);
    setError("");
  };

  const validateIdentityStep = () => {
    if (title.trim().length < 2 || lostLocation.trim().length < 2) {
      setError("Title and Lost Location must each be at least 2 characters.");
      return false;
    }
    const parsedDate = new Date(lostAt);
    if (Number.isNaN(parsedDate.getTime())) {
      setError("Please select a valid lost date & time.");
      return false;
    }
    setError("");
    return true;
  };

  const goToStep = (targetStep) => {
    if (targetStep > 1 && !validateIdentityStep()) {
      setStep(1);
      return;
    }
    setError("");
    setStep(targetStep);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (step < 4) {
      goToStep(step + 1);
      return;
    }

    setError("");
    if (!validateIdentityStep()) {
      setStep(1);
      return;
    }

    const parsedDate = new Date(lostAt);

    const fd = new FormData();
    fd.append("owner_id", auth?.user?.id || "usr-citizen-ananya");
    fd.append("title", title.trim());
    fd.append("category", category);
    fd.append("description", description.trim());
    fd.append("lost_location", lostLocation.trim());
    fd.append("lost_at", parsedDate.toISOString());
    fd.append("reward_inr", String(split.amt));
    fd.append("escrow_mode", escrowMode);

    if (serialOrImei.trim()) fd.append("serial_or_imei", serialOrImei.trim());
    if (lockscreenOtp.trim()) fd.append("lockscreen_otp", lockscreenOtp.trim());
    if (idLast4.trim()) fd.append("id_last4", idLast4.trim());
    if (idHolderName.trim()) fd.append("id_holder_name", idHolderName.trim());
    if (smartTagId.trim()) fd.append("smart_tag_id", smartTagId.trim());
    if (declaredContents.trim()) fd.append("declared_contents", declaredContents.trim());
    if (travelProofText.trim()) fd.append("travel_proof_text", travelProofText.trim());
    if (receiptText.trim()) fd.append("receipt_text", receiptText.trim());
    if (priorPhotoFile) fd.append("prior_photo_file", priorPhotoFile);
    if (travelProofFile) fd.append("travel_proof_file", travelProofFile);
    if (receiptFile) fd.append("receipt_file", receiptFile);

    setSubmitting(true);
    try {
      const created = await createLostPost(fd);
      toast.success(
        "Lost alert posted",
        `Protected reward ₹${split.amt.toLocaleString("en-IN")} locked with 14-day auto-refund.`
      );
      resetForm();
      if (onCreated) onCreated(created);
      onClose();
    } catch (err) {
      setError(err?.detail || err?.message || "Failed to publish lost alert.");
    } finally {
      setSubmitting(false);
    }
  };

  const categoryHint =
    category === "phone" || category === "laptop" || category === "tablet"
      ? "Recommended: Lockscreen Code + Serial/IMEI for instant Quick Match."
      : category === "wallet"
        ? "Recommended: ID Last-4 + Holder Name plus inside contents."
        : "Recommended: Hidden inside contents, travel ticket, and prior photo for Detail Check.";

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Report Lost Item + Protected Reward"
      subtitle="Your ownership proofs stay private on the server; optional reward locks with a 14-day automatic refund."
      badge={
        <StatusPill tone="gold" size="xs">
          Step {step} / 4
        </StatusPill>
      }
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* 4-Step Guided Wizard Stepper */}
        <nav aria-label="Lost Alert Wizard Steps" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {WIZARD_STEPS.map((ws) => {
            const isActive = step === ws.id;
            const isDone = step > ws.id;
            return (
              <button
                key={ws.id}
                type="button"
                onClick={() => goToStep(ws.id)}
                className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-semibold transition ${
                  isActive
                    ? "border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-inverse)] shadow-sm"
                    : isDone
                      ? "border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] text-[var(--accent-mint)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]/40"
                }`}
              >
                {isDone && <Check className="h-3.5 w-3.5 shrink-0" />}
                <span className="truncate">{ws.label}</span>
              </button>
            );
          })}
        </nav>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        {/* Step 1: Item Details */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Item Title *</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. iPhone 15 Pro / Wildcraft Backpack"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Category *</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1 sm:col-span-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Lost Date &amp; Time *</span>
                <input
                  type="datetime-local"
                  required
                  value={lostAt}
                  onChange={(e) => setLostAt(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                />
              </label>
            </div>

            <GoogleMapLocationPicker
              label="Lost Location * (Google Maps)"
              value={lostLocation}
              onChange={(val) => setLostLocation(val)}
              placeholder="Search or click on Google Map (e.g. CMRL Central Interchange)"
              required
              height="210px"
            />

            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Public Note (Avoid exposing secret inside details)
              </span>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief outer color / transit route note"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
              />
            </label>
          </div>
        )}

        {/* Step 2: Ownership Proofs */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--border-emerald)] bg-[var(--accent-emerald-soft)] px-3.5 py-2 text-xs text-[var(--accent-mint)]">
              <strong className="font-semibold">Tip ({category}):</strong> {categoryHint}
            </div>

            {/* Quick Match Proofs */}
            <GlassCard variant="subtle" padding="sm" className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--accent-mint)]">
                <ShieldCheck className="h-4 w-4 text-[var(--accent-emerald)]" />
                Quick Match Proofs (Private Server-Only)
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Lockscreen Code (Apple Lost Mode / Find Hub)
                  </span>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={lockscreenOtp}
                      onChange={(e) => setLockscreenOtp(e.target.value.toUpperCase())}
                      placeholder="FYN-7391"
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleGenerateOtp}
                      className="shrink-0 rounded-lg border border-[var(--border-gold)] bg-[var(--accent-gold-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-gold)] hover:brightness-95"
                    >
                      Gen Code
                    </button>
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Serial / IMEI (Stored Privately)
                  </span>
                  <input
                    type="text"
                    value={serialOrImei}
                    onChange={(e) => setSerialOrImei(e.target.value)}
                    placeholder="358888123456789"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Wallet / ID Last-4 Digits (DigiLocker)
                  </span>
                  <input
                    type="text"
                    maxLength={12}
                    value={idLast4}
                    onChange={(e) => setIdLast4(e.target.value)}
                    placeholder="4821"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">
                    ID Holder Name (Optional DigiLocker Match)
                  </span>
                  <input
                    type="text"
                    value={idHolderName}
                    onChange={(e) => setIdHolderName(e.target.value)}
                    placeholder="Ananya R."
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs text-[var(--text-secondary)]">
                    FYNDER Smart Tag ID (If attached)
                  </span>
                  <input
                    type="text"
                    list="fynder-smart-tags-datalist"
                    value={smartTagId}
                    onChange={(e) => setSmartTagId(e.target.value.toUpperCase())}
                    placeholder="FYN-TAG-CMRL01"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                  <datalist id="fynder-smart-tags-datalist">
                    {smartTags.map((t) => (
                      <option key={t.tag_id} value={t.tag_id}>
                        {t.item_label}
                      </option>
                    ))}
                  </datalist>
                </label>
              </div>
            </GlassCard>

            {/* Detail Check Evidence */}
            <GlassCard variant="subtle" padding="sm" className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--accent-gold)]">
                <Sparkles className="h-4 w-4" />
                Detail Check Evidence (Bags, Keys, Everyday Items)
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 sm:col-span-2">
                  <span className="text-xs text-[var(--text-secondary)]">
                    Hidden Inside Contents (Never shown publicly)
                  </span>
                  <input
                    type="text"
                    value={declaredContents}
                    onChange={(e) => setDeclaredContents(e.target.value)}
                    placeholder="e.g. blue umbrella, sony xm5 pouch, iitm library card"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">Travel Ticket / Route Proof</span>
                  <input
                    type="text"
                    value={travelProofText}
                    onChange={(e) => setTravelProofText(e.target.value)}
                    placeholder="CMRL Metro Ticket Guindy to Central"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs text-[var(--text-secondary)]">Purchase Receipt / Invoice Text</span>
                  <input
                    type="text"
                    value={receiptText}
                    onChange={(e) => setReceiptText(e.target.value)}
                    placeholder="Wildcraft GST Tax Invoice Paid"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                    <Upload className="h-3.5 w-3.5 text-[var(--text-muted)]" /> Prior Photo of Item
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setPriorPhotoFile(e.target.files?.[0] || null)}
                    className="block w-full text-xs text-[var(--text-muted)] file:mr-2 file:rounded-md file:border-0 file:bg-[var(--bg-surface-2)] file:px-2.5 file:py-1 file:text-xs file:text-[var(--text-primary)]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                    <Upload className="h-3.5 w-3.5 text-[var(--text-muted)]" /> Travel / Receipt File (Image or PDF)
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      aria-label="Travel proof file"
                      onChange={(e) => setTravelProofFile(e.target.files?.[0] || null)}
                      className="block w-full text-[11px] text-[var(--text-muted)] file:mr-1 file:rounded file:border-0 file:bg-[var(--bg-surface-2)] file:px-2 file:py-1 file:text-[11px] file:text-[var(--text-primary)]"
                    />
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      aria-label="Receipt proof file"
                      onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                      className="block w-full text-[11px] text-[var(--text-muted)] file:mr-1 file:rounded file:border-0 file:bg-[var(--bg-surface-2)] file:px-2 file:py-1 file:text-[11px] file:text-[var(--text-primary)]"
                    />
                  </div>
                </label>
              </div>
            </GlassCard>
          </div>
        )}

        {/* Step 3: Protected Reward */}
        {step === 3 && (
          <GlassCard variant="emerald" padding="md" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--accent-mint)]">
                <Coins className="h-4 w-4 text-[var(--accent-gold)]" />
                Protected Reward &amp; 14-Day Auto-Refund
              </div>
              <StatusPill tone="emerald" size="xs">
                85% Finder / 15% Platform
              </StatusPill>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">Voluntary Reward (INR ₹)</span>
                <input
                  type="number"
                  min="0"
                  step="50"
                  value={rewardInr}
                  onChange={(e) => setRewardInr(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 font-mono text-sm text-[var(--text-primary)] focus:border-[var(--accent-emerald)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[var(--text-secondary)]">Reward Hold Mode</span>
                <select
                  value={escrowMode}
                  onChange={(e) => setEscrowMode(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-[var(--text-primary)] focus:border-[var(--accent-emerald)] focus:outline-none"
                >
                  <option value="upi_escrow">UPI Protected Hold (India UPI)</option>
                  <option value="web3">Polygon Smart Escrow (FynderEscrow)</option>
                </select>
              </label>
            </div>

            <div className="grid gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3 text-xs sm:grid-cols-3">
              <div>
                <div className="text-[10px] uppercase text-[var(--text-muted)]">85% Finder Payout</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[var(--accent-mint)] tabular-nums">
                  ₹{split.finder.toLocaleString("en-IN")}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[var(--text-muted)]">15% Platform Fee</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[var(--accent-gold)] tabular-nums">
                  ₹{split.fee.toLocaleString("en-IN")}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[var(--text-muted)]">14-Day Refund Guard</div>
                <div className="mt-0.5 flex items-center gap-1 font-medium text-[var(--text-primary)]">
                  <Lock className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
                  100% Auto-Refund
                </div>
              </div>
            </div>
          </GlassCard>
        )}

        {/* Step 4: Review & Post */}
        {step === 4 && (
          <GlassCard variant="elevated" padding="md" className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                <CheckCircle2 className="h-4 w-4 text-[var(--accent-emerald)]" />
                Review Lost Alert &amp; Protected Reward
              </div>
              <StatusPill tone="gold" size="xs">
                Ready to Post
              </StatusPill>
            </div>

            <div className="grid gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-3.5 text-xs sm:grid-cols-2">
              <div>
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Item &amp; Category</div>
                <div className="mt-0.5 font-semibold text-[var(--text-primary)]">
                  {title.trim()} <span className="text-[var(--accent-primary)]">({category})</span>
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Location &amp; Lost Time</div>
                <div className="mt-0.5 text-[var(--text-primary)]">{lostLocation.trim()}</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {new Date(lostAt).toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Private Ownership Proofs</div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {attachedProofsSummary.length > 0 ? (
                    attachedProofsSummary.map((label) => (
                      <StatusPill key={label} tone="mint" size="xs">
                        {label}
                      </StatusPill>
                    ))
                  ) : (
                    <span className="text-[var(--text-muted)]">None attached yet (you can go back to Step 2)</span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[var(--text-muted)]">Protected Reward (14d Refund)</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[var(--accent-mint)] tabular-nums">
                  ₹{split.amt.toLocaleString("en-IN")}{" "}
                  <span className="font-sans text-[11px] font-normal text-[var(--text-secondary)]">
                    ({escrowMode === "web3" ? "Polygon Escrow" : "UPI Protected Hold"})
                  </span>
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  85% Finder ₹{split.finder.toLocaleString("en-IN")} &bull; 15% Platform ₹{split.fee.toLocaleString("en-IN")}
                </div>
              </div>
            </div>
          </GlassCard>
        )}

        {/* Wizard Navigation Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
          <div>
            {step > 1 ? (
              <GoldButton
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => goToStep(step - 1)}
                leftIcon={ArrowLeft}
              >
                Back
              </GoldButton>
            ) : (
              <GoldButton type="button" variant="ghost" size="sm" onClick={onClose}>
                Cancel
              </GoldButton>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step > 1 && (
              <GoldButton type="button" variant="ghost" size="sm" onClick={onClose}>
                Cancel
              </GoldButton>
            )}
            {step < 4 ? (
              <GoldButton
                type="button"
                variant="primary"
                size="sm"
                onClick={() => goToStep(step + 1)}
                rightIcon={ArrowRight}
              >
                Next Step
              </GoldButton>
            ) : (
              <GoldButton
                type="submit"
                variant="emerald"
                size="md"
                loading={submitting}
                leftIcon={Lock}
              >
                {submitting ? "Posting Alert..." : "Post Lost Alert + Lock Reward"}
              </GoldButton>
            )}
          </div>
        </div>
      </form>
    </ModalShell>
  );
}
