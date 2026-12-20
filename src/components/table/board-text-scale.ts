/**
 * Board text size preference (#990): a user-chosen percentage that scales the
 * Might badges on the board, persisted per browser in localStorage so a reload,
 * a reconnect or the spectator view keep the reader's own size. Any failure to
 * read or write storage falls back to the default.
 */

import { rememberPreference } from "@/lib/offline/store";

export const BOARD_TEXT_SCALE_STORAGE_KEY = "riftbound.boardTextScale";
export const BOARD_TEXT_SCALE_CHANGE_EVENT = "riftbound-board-text-scale-change";
export const BOARD_TEXT_SCALE_MIN = 100;
export const BOARD_TEXT_SCALE_MAX = 160;
export const BOARD_TEXT_SCALE_STEP = 5;
export const BOARD_TEXT_SCALE_DEFAULT = 130;

/** Clamps to the range and snaps to the slider step; junk falls back to the default. */
export function clampBoardTextScale(value: number): number {
  if (!Number.isFinite(value)) return BOARD_TEXT_SCALE_DEFAULT;
  const snapped = Math.round(value / BOARD_TEXT_SCALE_STEP) * BOARD_TEXT_SCALE_STEP;
  return Math.min(BOARD_TEXT_SCALE_MAX, Math.max(BOARD_TEXT_SCALE_MIN, snapped));
}

export function parseBoardTextScale(raw: string | null | undefined): number {
  if (raw === null || raw === undefined || raw.trim() === "") return BOARD_TEXT_SCALE_DEFAULT;
  const value = Number(raw);
  if (!Number.isFinite(value)) return BOARD_TEXT_SCALE_DEFAULT;
  return clampBoardTextScale(value);
}

export function boardTextScaleFactor(percent: number): number {
  return clampBoardTextScale(percent) / 100;
}

export function boardTextScaleValueText(percent: number): string {
  return `${clampBoardTextScale(percent)}%`;
}

function notify(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new Event(BOARD_TEXT_SCALE_CHANGE_EVENT));
  } catch {
    // Sem DOM (testes de nó): só o storage importa.
  }
}

export function readBoardTextScale(): number {
  if (typeof window === "undefined") return BOARD_TEXT_SCALE_DEFAULT;
  try {
    return parseBoardTextScale(window.localStorage.getItem(BOARD_TEXT_SCALE_STORAGE_KEY));
  } catch {
    return BOARD_TEXT_SCALE_DEFAULT;
  }
}

export function writeBoardTextScale(value: number): number {
  const next = clampBoardTextScale(value);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(BOARD_TEXT_SCALE_STORAGE_KEY, String(next));
    } catch {
      // Storage blocked: the choice still applies to this match.
    }
    rememberPreference(BOARD_TEXT_SCALE_STORAGE_KEY, String(next));
  }
  notify();
  return next;
}
