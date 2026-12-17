/**
 * The /play tutorial CTA (#292): opens practice against the Easy bot with the
 * first-match tips enabled, and changes to "Replay first match" once the player
 * has finished a match.
 */

import type { BotLevel } from "@/lib/sim/ai";
import { playPracticeHref } from "./equipped-deck";

export const TUTORIAL_LEVEL: BotLevel = "facil";
export const FIRST_MATCH_DONE_KEY = "riftbound.play.firstMatchDone";
export const FIRST_MATCH_DONE_EVENT = "riftbound-first-match-done";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function hasCompletedFirstMatch(store: Storage | null = storage()): boolean {
  try {
    return store?.getItem(FIRST_MATCH_DONE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markFirstMatchCompleted(store: Storage | null = storage()): void {
  try {
    store?.setItem(FIRST_MATCH_DONE_KEY, "1");
  } catch {
    // Storage blocked: the hub changes for this visit only.
  }
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new Event(FIRST_MATCH_DONE_EVENT));
    } catch {
      // Sem DOM (testes de nó): só o storage importa.
    }
  }
}

export function tutorialPracticeHref(equippedId: string): string {
  return playPracticeHref({
    opponent: "bot",
    equippedId,
    level: TUTORIAL_LEVEL,
  });
}
