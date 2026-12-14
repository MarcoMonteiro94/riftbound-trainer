"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import styles from "./SiteShell.module.css";
import { normalizeTheme, THEME_CHANGE_EVENT, THEME_STORAGE_KEY, type Theme } from "./theme";

function readTheme(): Theme {
  return normalizeTheme(document.documentElement.getAttribute("data-theme"));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(THEME_CHANGE_EVENT, onChange);
}

const serverTheme = (): Theme => "dark";

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, readTheme, serverTheme);

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage can be unavailable (private mode); the theme still switches for this page.
    }
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  };

  const label = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  return (
    <button
      type="button"
      className={styles.themeToggle}
      data-testid="theme-toggle"
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      {theme === "dark" ? (
        <Sun aria-hidden="true" size={20} strokeWidth={1.8} />
      ) : (
        <Moon aria-hidden="true" size={20} strokeWidth={1.8} />
      )}
    </button>
  );
}
