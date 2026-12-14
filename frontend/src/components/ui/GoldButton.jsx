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
    "bg-[var(--accent-primary)] text-[var(--text-inverse)] border-transparent shadow-sm hover:bg-[var(--accent-primary-hover)] active:opacity-95",
  emerald:
    "bg-[var(--accent-emerald)] text-white border-transparent shadow-sm hover:brightness-105 active:brightness-95",
  amber:
    "bg-[var(--accent-gold)] text-white border-transparent shadow-sm hover:bg-[var(--accent-gold-hover)] active:opacity-95",
  ghost:
    "bg-[var(--bg-surface-1)] text-[var(--text-primary)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] hover:border-[var(--accent-primary)]",
  outline:
    "bg-transparent text-[var(--accent-primary)] dark:text-sky-300 border-[var(--border-subtle)] hover:bg-[var(--accent-primary-soft)]",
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
