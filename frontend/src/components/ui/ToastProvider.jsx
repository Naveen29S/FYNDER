import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

const ToastContext = createContext({
  pushToast: () => {},
  dismissToast: () => {},
  success: () => {},
  error: () => {},
  info: () => {},
  warning: () => {}
});

const VARIANT_META = {
  success: {
    icon: CheckCircle2,
    border: "border-emerald-500/35",
    iconClass: "text-emerald-400"
  },
  error: {
    icon: XCircle,
    border: "border-rose-500/35",
    iconClass: "text-rose-400"
  },
  warning: {
    icon: AlertTriangle,
    border: "border-[var(--border-gold)]",
    iconClass: "text-[var(--accent-gold)]"
  },
  info: {
    icon: Info,
    border: "border-teal-500/35",
    iconClass: "text-teal-400"
  }
};

export function ToastProvider({ children, maxToasts = 4 }) {
  const [toasts, setToasts] = useState([]);
  const idCounter = useRef(0);
  const timersRef = useRef(new Map());

  const dismissToast = useCallback((id) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    ({ title, message, variant = "info", duration = 4200 }) => {
      const id = `toast-${++idCounter.current}`;
      const next = { id, title, message, variant };
      setToasts((prev) => [next, ...prev].slice(0, maxToasts));
      if (duration > 0) {
        const timer = setTimeout(() => {
          dismissToast(id);
        }, duration);
        timersRef.current.set(id, timer);
      }
      return id;
    },
    [dismissToast, maxToasts]
  );

  const success = useCallback(
    (title, message, duration) => pushToast({ title, message, variant: "success", duration }),
    [pushToast]
  );
  const error = useCallback(
    (title, message, duration) => pushToast({ title, message, variant: "error", duration }),
    [pushToast]
  );
  const info = useCallback(
    (title, message, duration) => pushToast({ title, message, variant: "info", duration }),
    [pushToast]
  );
  const warning = useCallback(
    (title, message, duration) => pushToast({ title, message, variant: "warning", duration }),
    [pushToast]
  );

  const value = useMemo(
    () => ({ pushToast, dismissToast, success, error, info, warning }),
    [pushToast, dismissToast, success, error, info, warning]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-relevant="additions removals"
        className="pointer-events-none fixed bottom-4 right-4 z-[90] flex w-[min(92vw,360px)] flex-col gap-2.5 sm:bottom-6 sm:right-6"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const meta = VARIANT_META[toast.variant] || VARIANT_META.info;
            const Icon = meta.icon;
            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, y: 18, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.96 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                role="status"
                className={`pointer-events-auto flex items-start gap-3 rounded-xl border bg-[var(--bg-glass-elevated)] px-3.5 py-3 shadow-[var(--shadow-modal)] backdrop-blur-xl ${meta.border}`}
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${meta.iconClass}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  {toast.title && (
                    <p className="text-xs font-semibold text-[var(--text-primary)] leading-snug">
                      {toast.title}
                    </p>
                  )}
                  {toast.message && (
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)] leading-relaxed">
                      {toast.message}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="rounded-md p-0.5 text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

export default ToastProvider;
