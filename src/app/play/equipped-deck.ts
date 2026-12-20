/**
 * The deck equipped on `/play`, remembered locally (no new backend): the
 * selected id lives in localStorage and is carried in the practice links.
 */

import type { BotLevel } from "@/lib/sim/ai";
import { rememberPreference } from "@/lib/offline/store";
import type { Seat } from "@/lib/sim/engine";
import { practiceHref } from "@/app/practice/practice-params";
import type { PracticeOpponent } from "@/app/practice/practice-params";

export const EQUIPPED_DECK_STORAGE_KEY = "riftbound.play.equippedDeck";
export const EQUIPPED_DECK_CHANGE_EVENT = "riftbound-equipped-deck-change";
export const DEFAULT_EQUIPPED_DECK = "annie";

export function normalizeEquippedDeck(
  stored: string | null,
  availableIds: readonly string[],
): string {
  if (stored !== null && availableIds.includes(stored)) return stored;
  if (availableIds.includes(DEFAULT_EQUIPPED_DECK)) return DEFAULT_EQUIPPED_DECK;
  return availableIds[0] ?? DEFAULT_EQUIPPED_DECK;
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Read the stored deck id; returns the fallback when unavailable or unreadable. */
export function readEquippedDeck(
  availableIds: readonly string[],
  store: Storage | null = storage(),
): string {
  let stored: string | null = null;
  try {
    stored = store?.getItem(EQUIPPED_DECK_STORAGE_KEY) ?? null;
  } catch {
    stored = null;
  }
  return normalizeEquippedDeck(stored, availableIds);
}

/** Persist the equipped deck id; storage failures are ignored (private mode, quota). */
export function writeEquippedDeck(id: string, store: Storage | null = storage()): void {
  try {
    store?.setItem(EQUIPPED_DECK_STORAGE_KEY, id);
  } catch {
    // The hub still works for this visit; only the memory across visits is lost.
  }
  rememberPreference(EQUIPPED_DECK_STORAGE_KEY, id);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(EQUIPPED_DECK_CHANGE_EVENT));
  }
}

/** The other starter for a starter deck, Garen for a saved deck (bot/hot-seat opponent). */
export function opponentDeckFor(equippedId: string): string {
  if (equippedId === "annie") return "garen";
  if (equippedId === "garen") return "annie";
  return "garen";
}

export interface PlayPracticeHrefOptions {
  /** When absent, `/practice` picks a random seed and keeps the rest of the query. */
  readonly seed?: number;
  readonly opponent: PracticeOpponent;
  readonly equippedId: string;
  /** Override Player 1 (starter shortcuts start with that starter). */
  readonly p1?: string;
  /** The bot difficulty; omitted when the practice default should apply. */
  readonly level?: BotLevel;
  /** Player 2's deck; the other starter when absent. */
  readonly p2?: string;
  /** Who is the First Player; the seed's draw when absent. */
  readonly first?: Seat;
}

/**
 * A practice link from the hub. `vs` is always explicit so the destination
 * reads the mode the person picked, even when it is the default bot.
 */
export function playPracticeHref({
  seed,
  opponent,
  equippedId,
  p1 = equippedId,
  level,
  p2 = opponentDeckFor(p1),
  first,
}: PlayPracticeHrefOptions): string {
  const url = new URL(
    seed === undefined ? "/practice" : practiceHref(seed, { p1, p2 }, opponent),
    "http://local",
  );
  if (seed !== undefined) {
    url.searchParams.set("seed", String(seed));
  }
  url.searchParams.set("p1", p1);
  url.searchParams.set("p2", p2);
  url.searchParams.set("vs", opponent);
  if (first !== undefined) url.searchParams.set("first", first);
  if (opponent === "bot" && level !== undefined) {
    url.searchParams.set("level", level);
  }
  return `${url.pathname}?${url.searchParams.toString()}`;
}
