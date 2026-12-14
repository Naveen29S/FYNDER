import { motion, useReducedMotion } from "framer-motion";

function clampScore(value, max = 100) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(max, numeric));
}

function resolveTone(pct, tone) {
  if (tone && tone !== "auto") return tone;
  if (pct >= 80) return "emerald";
  if (pct >= 55) return "gold";
  return "danger";
}

const FILL_CLASSES = {
  emerald: "bg-[var(--accent-emerald)]",
  gold: "bg-[var(--accent-gold)]",
  danger: "bg-rose-500",
  mint: "bg-[var(--accent-mint)]"
};

export function ScoreBar({
  label,
  value = 0,
  max = 100,
  threshold,
  tone = "auto",
  showValue = true,
  suffix = "%",
  size = "md",
  className = ""
}) {
  const shouldReduceMotion = useReducedMotion();
  const safeValue = clampScore(value, max);
  const pct = max > 0 ? Math.round((safeValue / max) * 100) : 0;
  const resolvedTone = resolveTone(pct, tone);
  const fillClass = FILL_CLASSES[resolvedTone] || FILL_CLASSES.emerald;
  const heightClass = size === "sm" ? "h-1.5" : size === "lg" ? "h-3" : "h-2";
  const thresholdPct =
    typeof threshold === "number" && max > 0 ? Math.max(0, Math.min(100, (threshold / max) * 100)) : null;

  return (
    <div className={`w-full space-y-1.5 ${className}`}>
      {(label || showValue) && (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-[var(--text-secondary)] truncate">{label}</span>
          {showValue && (
            <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
              {Math.round(safeValue)}
              {suffix}
            </span>
          )}
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={Math.round(safeValue)}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={label || "Score"}
        className={`relative w-full overflow-hidden rounded-full bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] ${heightClass}`}
      >
        <motion.div
          className={`h-full rounded-full ${fillClass}`}
          initial={shouldReduceMotion ? false : { width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={
            shouldReduceMotion
              ? { duration: 0 }
              : { duration: 0.65, ease: [0.22, 1, 0.36, 1] }
          }
        />
        {thresholdPct !== null && (
          <span
            aria-hidden="true"
            title={`Threshold: ${threshold}${suffix}`}
            className="absolute inset-y-0 w-0.5 bg-[var(--text-primary)]/75"
            style={{ left: `${thresholdPct}%` }}
          />
        )}
      </div>
    </div>
  );
}

export default ScoreBar;
