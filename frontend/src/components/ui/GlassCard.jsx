import { forwardRef } from "react";
import { motion, useReducedMotion } from "framer-motion";

const VARIANT_CLASSES = {
  default:
    "bg-[var(--bg-glass)] border-[var(--border-glass)] shadow-[var(--shadow-card)]",
  elevated:
    "bg-[var(--bg-glass-elevated)] border-[var(--border-subtle)] shadow-[var(--shadow-modal)]",
  emerald:
    "bg-[var(--bg-glass)] border-[var(--border-emerald)] shadow-[var(--shadow-card)]",
  subtle:
    "bg-[var(--bg-surface-1)] border-[var(--border-subtle)]"
};

const PADDING_CLASSES = {
  none: "",
  sm: "p-3.5",
  md: "p-5",
  lg: "p-6 sm:p-7"
};

export const GlassCard = forwardRef(function GlassCard(
  {
    as: Component = "div",
    variant = "default",
    padding = "md",
    interactive = false,
    animateEntrance = false,
    specular = true,
    className = "",
    children,
    ...rest
  },
  ref
) {
  const shouldReduceMotion = useReducedMotion();
  const variantClass = VARIANT_CLASSES[variant] || VARIANT_CLASSES.default;
  const paddingClass = PADDING_CLASSES[padding] ?? PADDING_CLASSES.md;
  const interactiveClass = interactive
    ? "transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[var(--border-emerald)] hover:shadow-[var(--shadow-modal)] cursor-pointer"
    : "transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]";

  const useMotion =
    (animateEntrance || interactive) &&
    typeof Component === "string" &&
    Boolean(motion[Component]);
  const Tag = useMotion ? motion[Component] : Component;

  const motionProps = useMotion
    ? {
        initial:
          animateEntrance && !shouldReduceMotion
            ? { opacity: 0, y: 12 }
            : false,
        animate:
          animateEntrance && !shouldReduceMotion
            ? { opacity: 1, y: 0 }
            : undefined,
        whileHover:
          interactive && !shouldReduceMotion ? { y: -2 } : undefined,
        whileTap:
          interactive && !shouldReduceMotion ? { scale: 0.99 } : undefined,
        transition: !shouldReduceMotion
          ? interactive
            ? { type: "spring", stiffness: 360, damping: 26 }
            : { duration: 0.4, ease: [0.22, 1, 0.36, 1] }
          : undefined
      }
    : {};

  return (
    <Tag
      ref={ref}
      className={`relative overflow-hidden rounded-[22px] border backdrop-blur-2xl ${variantClass} ${paddingClass} ${interactiveClass} ${className}`}
      {...motionProps}
      {...rest}
    >
      {specular && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r from-transparent via-[var(--specular-top)] to-transparent"
        />
      )}
      {children}
    </Tag>
  );
});

export default GlassCard;
