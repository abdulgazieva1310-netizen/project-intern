import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

export type ColorSchemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

interface ThemeContextValue {
  preference: ColorSchemePreference;
  resolvedTheme: ResolvedTheme;
  toggleTheme: () => void;
}

const STORAGE_KEY = "color-scheme";
const ThemeContext = createContext<ThemeContextValue | null>(null);

function getSystemTheme(): ResolvedTheme {
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

function readStoredPreference(): ColorSchemePreference {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Ignore storage access errors (private browsing / blocked storage).
  }
  return "system";
}

function applyMetaColorScheme(preference: ColorSchemePreference): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const value = preference === "system" ? "light dark" : preference;
  if (meta) {
    meta.setAttribute("content", value);
  } else {
    const created = document.createElement("meta");
    created.name = "color-scheme";
    created.content = value;
    document.head.appendChild(created);
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<ColorSchemePreference>(() => readStoredPreference());
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() => getSystemTheme());

  const resolvedTheme: ResolvedTheme = preference === "system" ? systemTheme : preference;

  useEffect(() => {
    applyMetaColorScheme(preference);
  }, [preference]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => {
      // Do NOT clear stored preference when OS changes (per Modern Web Guidance).
      setSystemTheme(event.matches ? "dark" : "light");
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return;
      if (event.newValue === "light" || event.newValue === "dark") {
        setPreference(event.newValue);
      } else {
        setPreference("system");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const toggleTheme = useCallback(() => {
    const currentSystem = getSystemTheme();
    const currentRendered: ResolvedTheme = preference === "system" ? currentSystem : preference;
    const target: ResolvedTheme = currentRendered === "dark" ? "light" : "dark";

    // Revert to system default when toggling back to match OS preference.
    if (target === currentSystem) {
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage write failure; theme still applies for this session.
      }
      setPreference("system");
    } else {
      try {
        window.localStorage.setItem(STORAGE_KEY, target);
      } catch {
        // Ignore storage write failure; theme still applies for this session.
      }
      setPreference(target);
    }
  }, [preference]);

  return (
    <ThemeContext.Provider value={{ preference, resolvedTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider.");
  }
  return context;
}
