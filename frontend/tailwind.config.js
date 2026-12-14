/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class", '[data-theme="dark"]'],
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        fynder: {
          ink: "#0B1320",
          slate: "#111C2E",
          panel: "#17253B",
          navy: "#1E3A5F",
          teal: "#0D9488",
          amber: "#D97706",
          cyan: "#0D9488",
          emerald: "#0D9488",
          rose: "#E11D48",
          canvas: "var(--bg-canvas)",
          surface1: "var(--bg-surface-1)",
          surface2: "var(--bg-surface-2)",
          primary: "var(--accent-primary)",
          gold: "var(--accent-gold)",
          mint: "var(--accent-mint)"
        },
        civic: {
          alabaster: "#F8FAFC",
          navy: "#1E3A5F",
          teal: "#0D9488",
          amber: "#D97706",
          charcoal: "#1E293B"
        }
      },
      fontFamily: {
        display: [
          "Plus Jakarta Sans",
          "Inter",
          "system-ui",
          "sans-serif"
        ],
        sans: [
          "Inter",
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "sans-serif"
        ],
        mono: [
          "JetBrains Mono",
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Monaco",
          "Consolas",
          "monospace"
        ]
      },
      borderRadius: {
        civic: "16px",
        "civic-lg": "20px"
      },
      boxShadow: {
        "glass-sm": "0 4px 18px -4px rgba(15, 23, 42, 0.08), inset 0 1px 0 0 rgba(255, 255, 255, 0.6)",
        "glass-lg": "0 18px 44px -12px rgba(15, 23, 42, 0.14), inset 0 1px 0 0 rgba(255, 255, 255, 0.7)",
        "gold-glow": "0 8px 24px -6px rgba(217, 119, 6, 0.25)",
        "emerald-glow": "0 8px 24px -6px rgba(13, 148, 136, 0.25)"
      },
      backdropBlur: {
        xs: "2px"
      }
    }
  },
  plugins: []
};
