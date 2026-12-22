"use client";

import { useEffect, useState } from "react";

const DESKTOP_PANEL_QUERY = "(min-width: 900px) and (min-height: 501px)";

/**
 * #1284: whether the desktop side panel layout is active. jsdom tests without
 * matchMedia default to the desktop layout, like the old media-less behavior.
 */
export function useDesktopPanel(): boolean {
  const [desktop, setDesktop] = useState(() => {
    if (typeof window === "undefined") return false;
    if (typeof window.matchMedia !== "function") return true;
    return window.matchMedia(DESKTOP_PANEL_QUERY).matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(DESKTOP_PANEL_QUERY);
    const update = () => setDesktop(query.matches);
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    query.addListener(update);
    return () => query.removeListener(update);
  }, []);
  return desktop;
}
