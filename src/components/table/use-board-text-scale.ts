"use client";

import { useSyncExternalStore } from "react";
import {
  BOARD_TEXT_SCALE_CHANGE_EVENT,
  BOARD_TEXT_SCALE_DEFAULT,
  readBoardTextScale,
} from "./board-text-scale";

function subscribe(onChange: () => void): () => void {
  window.addEventListener(BOARD_TEXT_SCALE_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(BOARD_TEXT_SCALE_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

const serverScale = (): number => BOARD_TEXT_SCALE_DEFAULT;

/** The persisted board text size in percent, read after hydration. */
export function useBoardTextScale(): number {
  return useSyncExternalStore(subscribe, readBoardTextScale, serverScale);
}
