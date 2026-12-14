import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

const THEME_STORAGE_KEY = "fynder-theme-v2";
const LOW_POWER_STORAGE_KEY = "fynder-low-power";

const ThemeContext = createContext({
  theme: "light",
  setTheme: () => {},
  toggleTheme: () => {},
  lowPowerMode: false,
  setLowPowerMode: () => {},
  toggleLowPowerMode: () => {}
});

function readInitialTheme() {
  if (typeof window === "undefined") return "light";
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Ignore storage access errors in private/restricted browsers
  }
  return "light";
}

function readInitialLowPower() {
  if (typeof window === "undefined") return false;
  try {
    const saved = window.localStorage.getItem(LOW_POWER_STORAGE_KEY);
    if (saved === "true" || saved === "false") return saved === "true";
  } catch {
    // Ignore storage access errors
  }
  return false;
}

export function ThemeProvider({ children, defaultTheme, defaultLowPower }) {
  const [theme, setThemeState] = useState(() => defaultTheme || readInitialTheme());
  const [lowPowerMode, setLowPowerState] = useState(() =>
    typeof defaultLowPower === "boolean" ? defaultLowPower : readInitialLowPower()
  );

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", theme);
    root.classList.toggle("dark", theme === "dark");
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", theme === "dark" ? "#0B1320" : "#F8FAFC");
    }
  }, [theme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LOW_POWER_STORAGE_KEY, String(lowPowerMode));
    } catch {
      // Ignore storage access errors
    }
  }, [lowPowerMode]);

  const setTheme = useCallback((next) => {
    setThemeState(next === "dark" ? "dark" : "light");
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === "dark" ? "light" : "dark"));
  }, []);

  const setLowPowerMode = useCallback((value) => {
    setLowPowerState(Boolean(value));
  }, []);

  const toggleLowPowerMode = useCallback(() => {
    setLowPowerState((prev) => !prev);
  }, []);

  const value = useMemo(
    () => ({
      theme,
      setTheme,
      toggleTheme,
      lowPowerMode,
      setLowPowerMode,
      toggleLowPowerMode
    }),
    [theme, setTheme, toggleTheme, lowPowerMode, setLowPowerMode, toggleLowPowerMode]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
