/**
 * Sideboarding between games of a match (Riftbound Tournament Rules
 * 403.3, 403.4, 601.1.c): pure over a `DeckList`, with no UI and no server.
 *
 * Rules:
 * - A sideboard is optional, up to `MAX_SIDEBOARD_SIZE` (10) cards, and holds
 *   only cards legal in the Main Deck (validated by `validateDeck`).
 * - Exchanges are one for one between the Main Deck and the sideboard, so the
 *   Main Deck keeps its size (40 in tournament play) and the sideboard keeps
 *   its card count.
 * - The Chosen Champion can become another champion unit that fits the Legend
 *   (same champion tag and domain identity), chosen from the Main Deck or from
 *   the sideboard after bringing it in with a swap.
 * - Legend, runes and battlefields never change.
 *
 * The outcome is the list for the next game or an English reason why the
 * changes are refused. The returned list is validated with `validateDeck`.
 */

import { getCardCatalog } from "./catalog";
import type { CatalogSummary } from "./catalog-schema";
import { validateDeck, type DeckList, type DeckListEntry } from "./deck-list";

/** One-for-one exchange: `out` leaves the Main Deck and `in` enters from the sideboard. */
export interface SideboardSwap {
  /** Card leaving the Main Deck (one copy); may be the current Chosen Champion. */
  readonly out: string;
  /** Card entering the Main Deck from the sideboard (one copy). */
  readonly in: string;
}

/** Sideboard changes for the next game. */
export interface SideboardChanges {
  /** One-for-one Main Deck ↔ sideboard swaps, applied in order. */
  readonly swaps?: readonly SideboardSwap[];
  /** The Chosen Champion for the next game; defaults to the current one. */
  readonly champion?: string;
}

export type SideboardResult =
  { readonly ok: true; readonly list: DeckList } | { readonly ok: false; readonly reason: string };

const byName = (a: { name: string }, b: { name: string }) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

const countsOf = (entries: readonly DeckListEntry[] | undefined): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const { name, count } of entries ?? []) counts.set(name, (counts.get(name) ?? 0) + count);
  return counts;
};

const addCount = (counts: Map<string, number>, name: string, delta: number) => {
  const next = (counts.get(name) ?? 0) + delta;
  if (next > 0) counts.set(name, next);
  else counts.delete(name);
};

const toEntries = (counts: ReadonlyMap<string, number>): DeckListEntry[] =>
  [...counts].map(([name, count]) => ({ name, count })).sort(byName);

const refused = (reason: string): SideboardResult => ({ ok: false, reason });

/**
 * Applies the sideboard plan for the next game. Accepts either the list of
 * swaps or a `SideboardChanges` object that also chooses a new Chosen
 * Champion. Never mutates `list`.
 */
export function applySideboard(
  list: DeckList,
  swaps: readonly SideboardSwap[] | SideboardChanges = [],
  catalog: readonly CatalogSummary[] = getCardCatalog(),
): SideboardResult {
  const changes: SideboardChanges = Array.isArray(swaps)
    ? { swaps: swaps as readonly SideboardSwap[] }
    : (swaps as SideboardChanges);
  const pairs = changes.swaps ?? [];

  const main = countsOf(list.mainDeck);
  if (list.champion !== "") addCount(main, list.champion, 1);
  const sideboard = countsOf(list.sideboard);

  for (const swap of pairs) {
    const { out, in: incoming } = swap;
    if (out === incoming)
      return refused(`Can't swap ${out} for itself: a sideboard exchange needs two cards.`);
    if ((main.get(out) ?? 0) < 1)
      return refused(`Can't swap out ${out}: it is not in the Main Deck.`);
    if ((sideboard.get(incoming) ?? 0) < 1)
      return refused(`Can't swap in ${incoming}: it is not in the Sideboard.`);
    addCount(main, out, -1);
    addCount(sideboard, out, 1);
    addCount(sideboard, incoming, -1);
    addCount(main, incoming, 1);
  }

  const requested = changes.champion;
  const champion = requested ?? list.champion;
  if (champion === "") return refused("The deck has no Chosen Champion for the next game.");
  if ((main.get(champion) ?? 0) < 1) {
    if (requested === undefined)
      return refused("The Chosen Champion left the Main Deck: choose another Chosen Champion.");
    if ((sideboard.get(champion) ?? 0) > 0)
      return refused(`${champion} is in the Sideboard: swap it into the Main Deck first.`);
    return refused(`${champion} is not in the Main Deck, so it cannot be the Chosen Champion.`);
  }

  if (pairs.length === 0 && champion === list.champion) {
    const unchangedIssues = validateDeck(list, catalog);
    if (unchangedIssues.length > 0)
      return refused(unchangedIssues.map((issue) => issue.message).join(" "));
    return { ok: true, list };
  }

  addCount(main, champion, -1);

  const sideboardEntries = toEntries(sideboard);
  const next: DeckList = {
    legend: list.legend,
    champion,
    mainDeck: toEntries(main),
    runes: list.runes.map((entry) => ({ ...entry })),
    battlefields: [...list.battlefields],
    ...(sideboardEntries.length > 0 ? { sideboard: sideboardEntries } : {}),
  };

  const issues = validateDeck(next, catalog);
  if (issues.length > 0) return refused(issues.map((issue) => issue.message).join(" "));
  return { ok: true, list: next };
}
