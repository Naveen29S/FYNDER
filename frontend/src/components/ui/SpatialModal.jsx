import { useEffect } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";

const SIZE_CLASSES = {
  sm: "sm:max-w-md",
  md: "sm:max-w-xl",
  lg: "sm:max-w-2xl",
  xl: "sm:max-w-4xl"
};

export function SpatialModal({
  open = true,
  onClose,
  title,
  subtitle,
  badge,
  stage3d,
  size = "lg",
  closeOnBackdrop = true,
  children,
  footer,
  className = ""
}) {
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose?.();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  const widthClass = SIZE_CLASSES[size] || SIZE_CLASSES.lg;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={title || "Dialog"}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0.01 : 0.22 }}
          onMouseDown={(event) => {
            if (closeOnBackdrop && event.target === event.currentTarget) {
              onClose?.();
            }
          }}
          className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-sm sm:items-center sm:p-5"
        >
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 24, scale: 0.97 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 16, scale: 0.98 }
            }
            transition={{
              duration: prefersReducedMotion ? 0.01 : 0.26,
              ease: [0.22, 1, 0.36, 1]
            }}
            className={`relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-[20px] border border-[var(--border-subtle)] bg-[var(--bg-glass-elevated)] shadow-[var(--shadow-modal)] backdrop-blur-xl sm:rounded-[20px] ${widthClass} ${className}`}
          >
            {/* Subtle top highlight */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[var(--specular-top)] to-transparent"
            />
            {/* Mobile drag handle indicator */}
            <span
              aria-hidden="true"
              className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-[var(--text-muted)]/35 sm:hidden"
            />

            {/* Optional 3D stage header */}
            {stage3d && (
              <div className="relative h-44 w-full shrink-0 overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)] sm:h-52">
                {stage3d}
              </div>
            )}

            {/* Header */}
            {(title || subtitle || badge || onClose) && (
              <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
                <div className="min-w-0 space-y-1">
                  {badge && <div className="flex items-center gap-2">{badge}</div>}
                  {title && (
                    <h2 className="font-display text-lg font-bold tracking-tight text-[var(--text-primary)] sm:text-xl">
                      {title}
                    </h2>
                  )}
                  {subtitle && (
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed sm:text-sm">
                      {subtitle}
                    </p>
                  )}
                </div>
                {onClose && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close modal"
                    className="shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-2 text-[var(--text-secondary)] transition-colors duration-300 hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-emerald)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}

            {/* Scrollable body */}
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
              {children}
            </div>

            {/* Optional footer */}
            {footer && (
              <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 px-5 py-3.5 sm:px-6">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default SpatialModal;
