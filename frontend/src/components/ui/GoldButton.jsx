import { forwardRef, isValidElement } from "react";
import { Loader2 } from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";

function renderButtonIcon(IconOrEl) {
  if (!IconOrEl) return null;
  if (isValidElement(IconOrEl)) return IconOrEl;
  const IconComp = IconOrEl;
  return <IconComp className="h-4 w-4 shrink-0" aria-hidden="true" />;
}

const VARIANT_CLASSES = {
  primary:
    "bg-gradient-to-b from-indigo-500 to-indigo-600 text-white border-indigo-400/20 shadow-[0_6px_18px_-4px_rgba(79,70,229,0.45)] hover:from-indigo-500 hover:to-indigo-700 active:opacity-95",
  emerald:
    "bg-gradient-to-b from-teal-500 to-teal-600 text-white border-teal-400/20 shadow-[0_6px_18px_-4px_rgba(13,148,136,0.42)] hover:brightness-105 active:brightness-95",
  amber:
    "bg-gradient-to-b from-amber-500 to-amber-600 text-white border-amber-400/25 shadow-[0_6px_18px_-4px_rgba(245,158,11,0.40)] hover:brightness-105 active:opacity-95",
  ghost:
    "bg-[var(--bg-surface-1)]/90 text-[var(--text-primary)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] hover:border-[var(--accent-primary)]",
  outline:
    "bg-transparent text-[var(--accent-primary)] dark:text-indigo-300 border-[var(--border-subtle)] hover:bg-[var(--accent-primary-soft)]",
  danger:
    "bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/20"
};

const SIZE_CLASSES = {
  sm: "h-8 px-3 text-xs gap-1.5 rounded-xl",
  md: "h-10 px-4 text-sm gap-2 rounded-xl",
  lg: "h-12 px-6 text-sm sm:text-base gap-2.5 rounded-2xl"
};

export const GoldButton = forwardRef(function GoldButton(
  {
    variant = "primary",
    size = "md",
    loading = false,
    disabled = false,
    leftIcon: LeftIcon,
    rightIcon: RightIcon,
    type = "button",
    className = "",
    children,
    ...rest
  },
  ref
) {
  const variantClass = VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary;
  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.md;
  const isDisabled = disabled || loading;
  const shouldReduceMotion = useReducedMotion();
  const canAnimate = !isDisabled && !shouldReduceMotion;

  return (
    <motion.button
      ref={ref}
      type={type}
      disabled={isDisabled}
      whileHover={canAnimate ? { y: -1 } : undefined}
      whileTap={canAnimate ? { scale: 0.97 } : undefined}
      transition={
        canAnimate
          ? { type: "spring", stiffness: 420, damping: 28, mass: 0.6 }
          : undefined
      }
      className={`inline-flex items-center justify-center border font-semibold tracking-tight transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-emerald)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)] disabled:opacity-50 disabled:pointer-events-none select-none ${variantClass} ${sizeClass} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        renderButtonIcon(LeftIcon)
      )}
      <span>{children}</span>
      {!loading ? renderButtonIcon(RightIcon) : null}
    </motion.button>
  );
});

export default GoldButton;
