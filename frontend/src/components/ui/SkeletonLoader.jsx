export function SkeletonLoader({
  variant = "card",
  count = 1,
  className = ""
}) {
  const items = Array.from({ length: Math.max(1, count) }, (_, i) => i);

  if (variant === "line") {
    return (
      <div className={`space-y-2.5 ${className}`} aria-busy="true" aria-live="polite">
        {items.map((idx) => (
          <div
            key={idx}
            className={`fynder-shimmer h-3.5 rounded-lg ${idx === items.length - 1 ? "w-2/3" : "w-full"}`}
          />
        ))}
      </div>
    );
  }

  if (variant === "pill") {
    return (
      <div className={`flex flex-wrap gap-2 ${className}`} aria-busy="true">
        {items.map((idx) => (
          <div key={idx} className="fynder-shimmer h-7 w-24 rounded-full" />
        ))}
      </div>
    );
  }

  if (variant === "metric") {
    return (
      <div className={`grid gap-3 ${className}`} aria-busy="true">
        {items.map((idx) => (
          <div
            key={idx}
            className="rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-4 space-y-2.5"
          >
            <div className="fynder-shimmer h-3 w-20 rounded" />
            <div className="fynder-shimmer h-7 w-28 rounded-lg" />
            <div className="fynder-shimmer h-2.5 w-32 rounded" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${className}`} aria-busy="true" aria-live="polite">
      {items.map((idx) => (
        <div
          key={idx}
          className="rounded-[18px] border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="fynder-shimmer h-4 w-1/3 rounded" />
            <div className="fynder-shimmer h-5 w-16 rounded-full" />
          </div>
          <div className="fynder-shimmer h-24 w-full rounded-2xl" />
          <div className="flex gap-2">
            <div className="fynder-shimmer h-3 w-1/2 rounded" />
            <div className="fynder-shimmer h-3 w-1/4 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

export default SkeletonLoader;
