"use client";

import { useSyncExternalStore } from "react";
import {
  MAIN_BUTTON_CHANGE_EVENT,
  MAIN_BUTTON_DESKTOP_MEDIA,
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
  media?.addEventListener?.("change", onChange);
  return () => {
    window.removeEventListener(MAIN_BUTTON_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
    media?.removeEventListener?.("change", onChange);
  };
}

const serverPosition = (): MainButtonPosition => "classic";

/** The resolved position for this device, read after hydration (Classic on the server). */
export function useMainButtonPosition(): MainButtonPosition {
  return useSyncExternalStore(
    subscribe,
    () => resolveMainButtonPosition(readStoredMainButtonPosition(), isMainButtonDesktop()),
    serverPosition,
  );
}
