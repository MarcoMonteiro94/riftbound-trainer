export type Theme = "dark" | "light";

export const THEME_STORAGE_KEY = "riftbound.theme";
export const THEME_CHANGE_EVENT = "riftbound-theme-change";

/** Anything but an explicit light value keeps the dark default. */
export function normalizeTheme(value: string | null | undefined): Theme {
  return value === "light" ? "light" : "dark";
}

/**
 * Runs in <head> before the body parses so a saved theme paints on the first
 * frame (no dark flash when the visitor chose light).
 */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(t==="light"||t==="dark"){document.documentElement.setAttribute("data-theme",t);}}catch(e){}})();`;
