import { useMemo, useState } from "react";
import { AlertTriangle, Coins, Lock, ShieldCheck, Sparkles, Upload } from "lucide-react";
import ModalShell from "./ModalShell";
import { CATEGORIES, createLostPost } from "../../services/api";

function defaultLocalDatetime(hoursAgo = 2) {
  const dt = new Date(Date.now() - hoursAgo * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export default function LostAlertModal({ open, onClose, auth, smartTags = [], onCreated }) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("phone");
  const [description, setDescription] = useState("");
  const [lostLocation, setLostLocation] = useState("");
  const [lostAt, setLostAt] = useState(() => defaultLocalDatetime(2));
  const [rewardInr, setRewardInr] = useState("1500");
  const [escrowMode, setEscrowMode] = useState("upi_escrow");

  // Tier A optional proofs
  const [lockscreenOtp, setLockscreenOtp] = useState("");
  const [serialOrImei, setSerialOrImei] = useState("");
  const [idLast4, setIdLast4] = useState("");
  const [idHolderName, setIdHolderName] = useState("");
  const [smartTagId, setSmartTagId] = useState("");

  // Tier B optional proofs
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

  const handleGenerateOtp = () => {
    const num = Math.floor(1000 + Math.random() * 9000);
    setLockscreenOtp(`FYN-${num}`);
  };

  const resetForm = () => {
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (title.trim().length < 2 || lostLocation.trim().length < 2) {
      setError("Title and Lost Location must each be at least 2 characters.");
      return;
    }

    const parsedDate = new Date(lostAt);
    if (Number.isNaN(parsedDate.getTime())) {
      setError("Please select a valid lost date & time.");
      return;
    }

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
      resetForm();
      if (onCreated) onCreated(created);
      onClose();
    } catch (err) {
      setError(err?.detail || err?.message || "Failed to publish lost alert.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Report Lost Item + Lock Escrow Bounty"
      subtitle="Owner proofs are hashed/stored server-side only; voluntary reward locks with a 14-day auto-refund timer."
      badge={
        <span className="rounded-full border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-medium text-cyan-300">
          Owner Alert + Escrow
        </span>
      }
      maxWidth="max-w-3xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Core Item Metadata */}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">Item Title *</span>
            <input
              type="text"
              required
              minLength={2}
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. iPhone 15 Pro / Wildcraft Backpack"
              className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">Category *</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">Lost Location *</span>
            <input
              type="text"
              required
              minLength={2}
              maxLength={200}
              value={lostLocation}
              onChange={(e) => setLostLocation(e.target.value)}
              placeholder="e.g. CMRL Central Interchange"
              className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-300">Exact Lost Date &amp; Time *</span>
            <input
              type="datetime-local"
              required
              value={lostAt}
              onChange={(e) => setLostAt(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-300">Public Summary (Avoid exposing secret contents)</span>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Brief outer color / transit corridor note"
            className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
          />
        </label>

        {/* Tier A Ownership Proofs */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
            <ShieldCheck className="h-4 w-4" />
            Tier A — Deterministic Proofs (Server-Only Secrets)
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <span className="text-xs text-slate-300">Lockscreen OTP (Apple Lost Mode / Find Hub)</span>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={lockscreenOtp}
                  onChange={(e) => setLockscreenOtp(e.target.value.toUpperCase())}
                  placeholder="FYN-7391"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleGenerateOtp}
                  className="shrink-0 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20"
                >
                  Gen OTP
                </button>
              </div>
            </div>

            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Serial / IMEI (Hashed SHA-256 + CEIR)</span>
              <input
                type="text"
                value={serialOrImei}
                onChange={(e) => setSerialOrImei(e.target.value)}
                placeholder="358888123456789"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Wallet / ID Last-4 Digits (DigiLocker)</span>
              <input
                type="text"
                maxLength={12}
                value={idLast4}
                onChange={(e) => setIdLast4(e.target.value)}
                placeholder="4821"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Pre-Registered FYNDER Smart Tag ID</span>
              <input
                type="text"
                list="fynder-smart-tags-datalist"
                value={smartTagId}
                onChange={(e) => setSmartTagId(e.target.value.toUpperCase())}
                placeholder="FYN-TAG-CMRL01"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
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
        </div>

        {/* Tier B Forensic AI Proofs */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
            <Sparkles className="h-4 w-4" />
            Tier B — 5-Signal Forensic AI Evidence (Bags, Keys, Everyday Items)
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs text-slate-300">Declared Hidden / Interior Contents (Never shown publicly)</span>
              <input
                type="text"
                value={declaredContents}
                onChange={(e) => setDeclaredContents(e.target.value)}
                placeholder="e.g. blue umbrella, sony xm5 pouch, iitm library card"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Proof of Travel / Presence OCR Text</span>
              <input
                type="text"
                value={travelProofText}
                onChange={(e) => setTravelProofText(e.target.value)}
                placeholder="CMRL Metro Ticket Guindy to Central"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Purchase Receipt / Warranty Text</span>
              <input
                type="text"
                value={receiptText}
                onChange={(e) => setReceiptText(e.target.value)}
                placeholder="Wildcraft GST Tax Invoice Paid"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="flex items-center gap-1 text-xs text-slate-300">
                <Upload className="h-3.5 w-3.5 text-slate-400" /> Prior Photo (Visual Twin)
              </span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setPriorPhotoFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-400 file:mr-2 file:rounded-md file:border-0 file:bg-slate-800 file:px-2.5 file:py-1 file:text-xs file:text-slate-200 hover:file:bg-slate-700"
              />
            </label>

            <label className="block space-y-1">
              <span className="flex items-center gap-1 text-xs text-slate-300">
                <Upload className="h-3.5 w-3.5 text-slate-400" /> Travel / Receipt File (Image or PDF)
              </span>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  aria-label="Travel proof file"
                  onChange={(e) => setTravelProofFile(e.target.files?.[0] || null)}
                  className="block w-full text-[11px] text-slate-400 file:mr-1 file:rounded file:border-0 file:bg-slate-800 file:px-2 file:py-1 file:text-[11px] file:text-slate-200"
                />
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  aria-label="Receipt proof file"
                  onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                  className="block w-full text-[11px] text-slate-400 file:mr-1 file:rounded file:border-0 file:bg-slate-800 file:px-2 file:py-1 file:text-[11px] file:text-slate-200"
                />
              </div>
            </label>
          </div>
        </div>

        {/* Voluntary Bounty + Dual-Mode Escrow */}
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3.5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
              <Coins className="h-4 w-4" />
              Voluntary Escrow Bounty &amp; 14-Day Protection
            </div>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
              85% Finder / 15% FYNDER
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Voluntary Reward (INR ₹)</span>
              <input
                type="number"
                min="0"
                step="50"
                value={rewardInr}
                onChange={(e) => setRewardInr(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-slate-300">Escrow Mode</span>
              <select
                value={escrowMode}
                onChange={(e) => setEscrowMode(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
              >
                <option value="upi_escrow">UPI-Escrow (Instant Sandbox / India UPI)</option>
                <option value="web3">Polygon Amoy Web3 (FynderEscrow.sol)</option>
              </select>
            </label>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-xs">
            <div className="flex items-center gap-2 text-slate-300">
              <Lock className="h-3.5 w-3.5 text-emerald-400" />
              <span>
                Finder Payout: <strong className="font-mono text-emerald-300">₹{split.finder.toLocaleString("en-IN")}</strong>{" "}
                &bull; Platform Fee: <strong className="font-mono text-slate-200">₹{split.fee.toLocaleString("en-IN")}</strong>
              </span>
            </div>
            <span className="text-[11px] text-amber-300">Auto-refunds 100% if unclaimed after 14 days</span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-400 disabled:opacity-50"
          >
            {submitting ? "Locking Alert & Escrow..." : "Publish Lost Alert + Lock Bounty"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
