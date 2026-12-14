import { Component, useEffect, useState } from "react";

export function usePageVisible() {
  const [visible, setVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden"
  );

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const handleVisibility = () => {
      setVisible(document.visibilityState !== "hidden");
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, []);

  return visible;
}

export function detectWebGLSupport() {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") || canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

export function DefaultShieldFallbackSvg({ className = "h-full w-full" }) {
  return (
    <div
      className={`flex items-center justify-center bg-gradient-to-b from-[#091916]/60 to-[#050E0C]/80 ${className}`}
      role="img"
      aria-label="FYNDER Vault Shield"
    >
      <svg viewBox="0 0 180 180" className="h-36 w-36 drop-shadow-[0_0_24px_rgba(16,185,129,0.28)]">
        <defs>
          <linearGradient id="fy-shield-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0F2621" />
            <stop offset="100%" stopColor="#050E0C" />
          </linearGradient>
          <linearGradient id="fy-gold-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F0CF89" />
            <stop offset="50%" stopColor="#E2B45C" />
            <stop offset="100%" stopColor="#B47D1E" />
          </linearGradient>
        </defs>
        <circle cx="90" cy="90" r="74" fill="none" stroke="rgba(16,185,129,0.22)" strokeWidth="1.2" strokeDasharray="6 6" />
        <circle cx="90" cy="90" r="58" fill="none" stroke="rgba(226,180,92,0.32)" strokeWidth="1" />
        <path
          d="M90 26 L138 45 L132 102 C128 127 110 146 90 156 C70 146 52 127 48 102 L42 45 Z"
          fill="url(#fy-shield-grad)"
          stroke="url(#fy-gold-grad)"
          strokeWidth="3"
        />
        <polygon points="90,56 108,88 90,118 72,88" fill="rgba(16,185,129,0.28)" stroke="#6EE7B7" strokeWidth="1.5" />
        <circle cx="90" cy="88" r="7" fill="#10B981" />
      </svg>
    </div>
  );
}

export class ThreeCanvasBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, contextLost: false };
    this.handleContextLost = this.handleContextLost.bind(this);
    this.handleContextRestored = this.handleContextRestored.bind(this);
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch() {
    // Error captured cleanly by boundary; renders SVG fallback.
  }

  handleContextLost(event) {
    if (event && typeof event.preventDefault === "function") {
      event.preventDefault();
    }
    this.setState({ contextLost: true });
  }

  handleContextRestored() {
    this.setState({ contextLost: false });
  }

  render() {
    const { hasError, contextLost } = this.state;
    const { fallback, children, className = "" } = this.props;

    if (hasError || contextLost) {
      return fallback || <DefaultShieldFallbackSvg className={className} />;
    }

    return (
      <div
        className={`relative h-full w-full ${className}`}
        onContextMenu={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    );
  }
}

export function attachWebGLContextHandlers(canvas, onLost, onRestored) {
  if (!canvas || typeof canvas.addEventListener !== "function") return () => {};
  const handleLost = (event) => {
    event.preventDefault();
    onLost?.(event);
  };
  const handleRestored = (event) => {
    onRestored?.(event);
  };
  canvas.addEventListener("webglcontextlost", handleLost, false);
  canvas.addEventListener("webglcontextrestored", handleRestored, false);
  return () => {
    canvas.removeEventListener("webglcontextlost", handleLost, false);
    canvas.removeEventListener("webglcontextrestored", handleRestored, false);
  };
}

export default ThreeCanvasBoundary;
