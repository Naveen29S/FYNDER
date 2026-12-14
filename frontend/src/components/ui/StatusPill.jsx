import { isValidElement } from "react";

function renderPillIcon(IconOrEl) {
  if (!IconOrEl) return null;
  if (isValidElement(IconOrEl)) return IconOrEl;
  const IconComp = IconOrEl;
  return <IconComp className="h-3 w-3 shrink-0" aria-hidden="true" />;
}

const TONE_CLASSES = {
  emerald: {
    pill: "bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] border-[var(--border-emerald)]",
    dot: "bg-[var(--accent-emerald)]"
  },
  gold: {
    pill: "bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] border-[var(--border-gold)]",
    dot: "bg-[var(--accent-gold)]"
  },
  mint: {
    pill: "bg-[var(--accent-emerald-soft)] text-[var(--accent-mint)] border-[var(--border-emerald)]",
    dot: "bg-[var(--accent-mint)]"
  },
  danger: {
    pill: "bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/30",
    dot: "bg-rose-500"
  },
  info: {
    pill: "bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--border-subtle)]",
    dot: "bg-[var(--accent-primary)]"
  },
  neutral: {
    pill: "bg-[var(--bg-surface-2)] text-[var(--text-secondary)] border-[var(--border-subtle)]",
    dot: "bg-[var(--text-muted)]"
  }
};

export function StatusPill({
  tone = "emerald",
  dot = false,
  pulse = false,
  icon: Icon,
  size = "sm",
  className = "",
  children
}) {
  const styles = TONE_CLASSES[tone] || TONE_CLASSES.neutral;
  const sizeClass =
    size === "xs"
      ? "px-2 py-0.5 text-[10px] gap-1"
      : "px-2.5 py-1 text-[11px] gap-1.5";

  return (
    <span
      className={`inline-flex items-center rounded-full border font-semibold tracking-wide whitespace-nowrap transition-colors duration-300 ${styles.pill} ${sizeClass} ${className}`}
    >
      {dot && (
        <span className="relative inline-flex h-1.5 w-1.5 shrink-0" aria-hidden="true">
          {pulse && (
            <span
              className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-70 ${styles.dot}`}
            />
          )}
          <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${styles.dot}`} />
        </span>
      )}
      {renderPillIcon(Icon)}
      <span>{children}</span>
    </span>
  );
}

export default StatusPill;
