/**
 * Where the primary action (Resolve, Pass Focus, End Turn) sits on desktop
 * (#1294): Center, in a band between the battlefields and the player's zone,
 * or Classic (the existing places). The choice is per device, in localStorage;
 * phones always keep Classic. Without storage the desktop defaults to Center.
 */

import { rememberPreference } from "@/lib/offline/store";

export type MainButtonPosition = "center" | "classic";

export const MAIN_BUTTON_POSITIONS: readonly MainButtonPosition[] = ["center", "classic"];
export const MAIN_BUTTON_STORAGE_KEY = "riftbound.mainButtonPosition";
export const MAIN_BUTTON_CHANGE_EVENT = "riftbound-main-button-position-change";
/** The layout that uses Center and shows the preference: the desktop board. */
export const MAIN_BUTTON_DESKTOP_MEDIA = "(min-width: 900px) and (min-height: 501px)";

/** The stored choice, or null when missing, blocked or not a known position. */
export function parseMainButtonPosition(raw: string | null | undefined): MainButtonPosition | null {
  if (raw === "center" || raw === "classic") return raw;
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

/** The position for this screen: Classic on phones; desktop uses the stored choice or Center. */
export function resolveMainButtonPosition(
  stored: MainButtonPosition | null,
  desktop: boolean,
): MainButtonPosition {
  if (!desktop) return "classic";
  return stored ?? "center";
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
