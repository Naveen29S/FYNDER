import { useEffect } from "react";
import { X } from "lucide-react";

export default function ModalShell({
  open,
  onClose,
  title,
  subtitle = "",
  badge = null,
  maxWidth = "max-w-3xl",
  children
}) {
  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", handleKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex max-h-[94vh] w-full ${maxWidth} flex-col overflow-hidden rounded-t-2xl border border-slate-700/80 bg-slate-900 shadow-2xl shadow-cyan-950/30 sm:rounded-2xl`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 bg-slate-900/95 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight text-white sm:text-lg">{title}</h2>
              {badge}
            </div>
            {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg border border-slate-700/70 bg-slate-800/80 p-1.5 text-slate-300 transition hover:border-slate-500 hover:bg-slate-700 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}
