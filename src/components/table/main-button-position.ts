/**
 * Where the primary action (Resolve, Pass Focus, End Turn) sits (#1294,
 * #1295): the five positions of the approved prototype, saved per device.
 * Desktop defaults to Center; phones default to Classic. The layout follows
 * the screen, not the stored value: the desktop board is >=900x501, the phone
 * layouts are anything else (portrait or landscape).
 */

import { rememberPreference } from "@/lib/offline/store";

export type MainButtonPosition = "center" | "side" | "hand" | "table" | "classic";

export const MAIN_BUTTON_POSITIONS: readonly MainButtonPosition[] = [
  "center",
  "side",
  "hand",
  "table",
  "classic",
];
export const MAIN_BUTTON_STORAGE_KEY = "riftbound.mainButtonPosition";
export const MAIN_BUTTON_CHANGE_EVENT = "riftbound-main-button-position-change";
/** The desktop board (the one with the canvas and the side panel). */
export const MAIN_BUTTON_DESKTOP_MEDIA = "(min-width: 900px) and (min-height: 501px)";

/** The default position for this layout: Center on desktop, Classic on phones. */
export function defaultMainButtonPosition(desktop: boolean): MainButtonPosition {
  return desktop ? "center" : "classic";
}

/** The stored choice, or null when missing, blocked or not a known position. */
export function parseMainButtonPosition(raw: string | null | undefined): MainButtonPosition | null {
  if (
    raw === "center" ||
    raw === "side" ||
    raw === "hand" ||
    raw === "table" ||
    raw === "classic"
  ) {
    return raw;
  }
  return null;
}

export function readStoredMainButtonPosition(): MainButtonPosition | null {
  if (typeof window === "undefined") return null;
  try {
    return parseMainButtonPosition(window.localStorage.getItem(MAIN_BUTTON_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** The position for this screen: the stored choice, or the layout's default. */
export function resolveMainButtonPosition(
  stored: MainButtonPosition | null,
  desktop: boolean,
): MainButtonPosition {
  return stored ?? defaultMainButtonPosition(desktop);
}

/** Persists the choice for this device; a blocked storage keeps the current match's choice. */
export function writeMainButtonPosition(position: MainButtonPosition): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MAIN_BUTTON_STORAGE_KEY, position);
  } catch {
    // Storage blocked: the choice still applies to this match.
  }
  rememberPreference(MAIN_BUTTON_STORAGE_KEY, position);
  try {
    window.dispatchEvent(new Event(MAIN_BUTTON_CHANGE_EVENT));
  } catch {
    // Sem DOM (testes): só o storage importa.
  }
}

/** Reads the media query result, false where matchMedia is missing or there is no layout (jsdom). */
export function isMainButtonDesktop(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  if (document.documentElement.clientWidth === 0) return false;
  return window.matchMedia(MAIN_BUTTON_DESKTOP_MEDIA).matches;
}
