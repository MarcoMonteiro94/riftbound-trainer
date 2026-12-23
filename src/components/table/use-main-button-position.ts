"use client";

import { useSyncExternalStore } from "react";
import {
  MAIN_BUTTON_CHANGE_EVENT,
  MAIN_BUTTON_DESKTOP_MEDIA,
  defaultMainButtonPosition,
  isMainButtonDesktop,
  readStoredMainButtonPosition,
  resolveMainButtonPosition,
  type MainButtonPosition,
} from "./main-button-position";

function subscribe(onChange: () => void): () => void {
  window.addEventListener(MAIN_BUTTON_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  const media =
    typeof window.matchMedia === "function" ? window.matchMedia(MAIN_BUTTON_DESKTOP_MEDIA) : null;
  const landscape =
    typeof window.matchMedia === "function" ? window.matchMedia("(max-height: 500px)") : null;
  media?.addEventListener?.("change", onChange);
  landscape?.addEventListener?.("change", onChange);
  return () => {
    window.removeEventListener(MAIN_BUTTON_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
    media?.removeEventListener?.("change", onChange);
    landscape?.removeEventListener?.("change", onChange);
  };
}

const serverPosition = (): MainButtonPosition => "classic";
const serverDesktop = (): boolean => false;

/** The resolved position for this device, read after hydration (Classic on the server). */
export function useMainButtonPosition(): MainButtonPosition {
  return useSyncExternalStore(
    subscribe,
    () => resolveMainButtonPosition(readStoredMainButtonPosition(), isMainButtonDesktop()),
    serverPosition,
  );
}

/** Whether this screen uses the desktop board (and its centered band), read after hydration. */
export function useMainButtonDesktop(): boolean {
  return useSyncExternalStore(subscribe, () => isMainButtonDesktop(), serverDesktop);
}

export function isMainButtonLandscape(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(max-height: 500px)").matches;
}

/** Whether the phone is in landscape (short) layout. */
export function useMainButtonLandscape(): boolean {
  return useSyncExternalStore(subscribe, isMainButtonLandscape, serverDesktop);
}

/** The default for this layout (Center desktop, Classic phone). */
export function useDefaultMainButtonPosition(): MainButtonPosition {
  return defaultMainButtonPosition(useMainButtonDesktop());
}
