/**
 * Deck editor operations: pure functions over `DeckList` and the catalog.
 * The editor UI (`/decks`) calls these; `validateDeck` stays the single
 * judge of legality. Here live the rules of *adding* a card: what the picker
 * offers (legend, champion, domain identity) and why an add is blocked.
 *
 * Player-facing strings are in English. Lists stay sorted by name so a saved
 * deck read back from the database equals the list in memory.
 */

import { DUEL_BATTLEFIELDS_PER_PLAYER, RUNE_DECK_SIZE, type Domain } from "@/lib/sim/engine";
import type { CatalogSummary } from "./catalog-schema";
import {
  legendChampionTags,
  MAX_COPIES,
  MAX_SIDEBOARD_SIZE,
  MAX_SIGNATURES,
  MIN_MAIN_DECK_SIZE,
  type DeckList,
  type DeckListEntry,
} from "./deck-list";

export { MAX_COPIES, MAX_SIDEBOARD_SIZE, MAX_SIGNATURES, MIN_MAIN_DECK_SIZE };
export const RUNE_COUNT = RUNE_DECK_SIZE;
export const BATTLEFIELD_COUNT = DUEL_BATTLEFIELDS_PER_PLAYER;
/** The cost curve groups every cost from here up in one bar. */
export const CURVE_MAX_COST = 7;

const MAIN_DECK_TYPES: ReadonlySet<CatalogSummary["type"]> = new Set(["unit", "gear", "spell"]);

const byName = (a: { name: string }, b: { name: string }) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

const sum = (entries: readonly DeckListEntry[]) => entries.reduce((n, e) => n + e.count, 0);

export const emptyDeckList = (): DeckList => ({
  legend: "",
  champion: "",
  mainDeck: [],
  runes: [],
  battlefields: [],
});

/** A card fits a domain identity when all its domains are in it; colorless fits any (103.2.b.3–5). */
export function fitsIdentity(card: CatalogSummary, legend: CatalogSummary | undefined): boolean {
  if (legend === undefined) return false;
  const identity = new Set<Domain>(legend.domains);
  return card.domains.every((d) => identity.has(d));
}

const hasChampionTag = (card: CatalogSummary, legend: CatalogSummary) => {
  const tags = legendChampionTags(legend);
  return card.tags.some((tag) => tags.includes(tag));
};

export const findLegend = (list: DeckList, catalog: readonly CatalogSummary[]) =>
  catalog.find((card) => card.type === "legend" && card.name === list.legend);

/** Legends of the catalog that have at least one Chosen Champion, by name (#887). */
export const legendOptions = (catalog: readonly CatalogSummary[]): CatalogSummary[] =>
  catalog
    .filter(
      (card) =>
        card.type === "legend" &&
        catalog.some(
          (unit) =>
            unit.type === "unit" &&
            unit.supertype === "champion" &&
            hasChampionTag(unit, card) &&
            fitsIdentity(unit, card),
        ),
    )
    .sort(byName);

/** Champion units that can be the Chosen Champion of the legend (103.3.a.2). */
export function championOptions(
  catalog: readonly CatalogSummary[],
  legend: CatalogSummary | undefined,
): CatalogSummary[] {
  if (legend === undefined) return [];
  return catalog
    .filter(
      (card) =>
        card.type === "unit" &&
        card.supertype === "champion" &&
        hasChampionTag(card, legend) &&
        fitsIdentity(card, legend),
    )
    .sort(byName);
}

/** What the picker offers for each slot: the catalog filtered by domain identity. */
export type DeckSlotKind = "main" | "rune" | "battlefield" | "sideboard";

export function candidatesFor<T extends CatalogSummary>(
  catalog: readonly T[],
  legend: CatalogSummary | undefined,
  slot: DeckSlotKind,
): T[] {
  if (legend === undefined) return [];
  return catalog.filter((card) => {
    if (!fitsIdentity(card, legend)) return false;
    if (slot === "rune") return card.type === "rune";
    if (slot === "battlefield") return card.type === "battlefield";
    if (!MAIN_DECK_TYPES.has(card.type) || card.supertype === "token") return false;
    return card.supertype !== "signature" || hasChampionTag(card, legend);
  });
}

/** Copies of a name in the Main Deck, the Chosen Champion included (103.3.b.1). */
export function copiesInMainDeck(list: DeckList, name: string): number {
  const listed = list.mainDeck.find((entry) => entry.name === name)?.count ?? 0;
  return listed + (list.champion === name ? 1 : 0);
}

/** Copies of a name in the Main Deck, sideboard and Chosen Champion together (403.4). */
export function copiesInDeck(list: DeckList, name: string): number {
  const sideboard = list.sideboard?.find((entry) => entry.name === name)?.count ?? 0;
  return copiesInMainDeck(list, name) + sideboard;
}

const signaturesIn = (list: DeckList, catalog: readonly CatalogSummary[]) =>
  list.mainDeck.reduce(
    (n, { name, count }) =>
      n + (catalog.find((c) => c.name === name)?.supertype === "signature" ? count : 0),
    0,
  );

/** The slot a card goes to when added outside the editor; Legends are not added to a deck. */
export function addSlotFor(card: CatalogSummary): DeckSlotKind | null {
  if (card.type === "legend") return null;
  if (card.type === "rune") return "rune";
  if (card.type === "battlefield") return "battlefield";
  return "main";
}

/** Why a card cannot be added to its slot now, or `null` when it can. */
export function addBlockReason(
  list: DeckList,
  card: CatalogSummary,
  slot: DeckSlotKind,
  catalog: readonly CatalogSummary[],
): string | null {
  const legend = findLegend(list, catalog);
  if (legend === undefined) return "Choose a Legend first: it sets which cards the deck can use.";
  if (!fitsIdentity(card, legend))
    return `${card.name} is outside ${legend.name}'s domain identity.`;
  if (slot === "rune") {
    if (card.type !== "rune") return `${card.name} is not a Rune.`;
    return sum(list.runes) >= RUNE_COUNT
      ? `The Rune Deck is full: it holds exactly ${RUNE_COUNT} runes. Remove one first.`
      : null;
  }
  if (slot === "battlefield") {
    if (card.type !== "battlefield") return `${card.name} is not a Battlefield.`;
    if (list.battlefields.includes(card.name))
      return `${card.name} is already in the deck: Battlefields must have different names.`;
    return list.battlefields.length >= BATTLEFIELD_COUNT
      ? `The deck is full: it holds exactly ${BATTLEFIELD_COUNT} Battlefields. Remove one first.`
      : null;
  }
  if (!MAIN_DECK_TYPES.has(card.type) || card.supertype === "token")
    return `${card.name} cannot go in the ${slot === "sideboard" ? "Sideboard" : "Main Deck"}: only Units, Gear and Spells can.`;
  const copies = copiesInDeck(list, card.name);
  if (copies >= MAX_COPIES) {
    const champion = list.champion === card.name ? " The Chosen Champion counts as one." : "";
    return `Can't add another ${card.name}: a deck holds at most ${MAX_COPIES} copies of a card.${champion}`;
  }
  if (slot === "sideboard" && sum(list.sideboard ?? []) >= MAX_SIDEBOARD_SIZE)
    return `The Sideboard is full: it holds at most ${MAX_SIDEBOARD_SIZE} cards. Remove one first.`;
  if (card.supertype === "signature") {
    if (!hasChampionTag(card, legend))
      return `${card.name} is a Signature card of another champion.`;
    if (slot === "main" && signaturesIn(list, catalog) >= MAX_SIGNATURES)
      return `Can't add ${card.name}: a deck holds at most ${MAX_SIGNATURES} Signature cards.`;
  }
  return null;
}

function adjust(entries: readonly DeckListEntry[], name: string, delta: number): DeckListEntry[] {
  const found = entries.find((e) => e.name === name);
  const count = (found?.count ?? 0) + delta;
  const rest = entries.filter((e) => e.name !== name);
  return [...rest, ...(count > 0 ? [{ name, count }] : [])].sort(byName);
}

/** Sets the sideboard entries, omitting the field when empty (the database shape). */
function withSideboard(list: DeckList, entries: readonly DeckListEntry[]): DeckList {
  if (entries.length > 0) return { ...list, sideboard: entries };
  return {
    legend: list.legend,
    champion: list.champion,
    mainDeck: list.mainDeck,
    runes: list.runes,
    battlefields: list.battlefields,
  };
}

/** Adds one copy; the list comes back unchanged when `addBlockReason` blocks it. */
export function addCard(
  list: DeckList,
  card: CatalogSummary,
  slot: DeckSlotKind,
  catalog: readonly CatalogSummary[],
): DeckList {
  if (addBlockReason(list, card, slot, catalog) !== null) return list;
  if (slot === "battlefield")
    return { ...list, battlefields: [...list.battlefields, card.name].sort() };
  if (slot === "rune") return { ...list, runes: adjust(list.runes, card.name, 1) };
  if (slot === "sideboard") return withSideboard(list, adjust(list.sideboard ?? [], card.name, 1));
  return { ...list, mainDeck: adjust(list.mainDeck, card.name, 1) };
}

/** Removes one copy (a no-op when there is none). */
export function removeCard(list: DeckList, name: string, slot: DeckSlotKind): DeckList {
  if (slot === "battlefield")
    return { ...list, battlefields: list.battlefields.filter((n) => n !== name) };
  if (slot === "rune") return { ...list, runes: adjust(list.runes, name, -1) };
  if (slot === "sideboard") return withSideboard(list, adjust(list.sideboard ?? [], name, -1));
  return { ...list, mainDeck: adjust(list.mainDeck, name, -1) };
}

/**
 * Picks the Legend. Cards outside the new domain identity and a champion that
 * no longer fits are dropped; the rest stays.
 */
export function setLegend(
  list: DeckList,
  legendName: string,
  catalog: readonly CatalogSummary[],
): DeckList {
  const legend = catalog.find((c) => c.type === "legend" && c.name === legendName);
  if (legend === undefined) return list;
  const keep = (name: string) => {
    const card = catalog.find((c) => c.name === name);
    return card !== undefined && fitsIdentity(card, legend);
  };
  const champion = championOptions(catalog, legend).some((c) => c.name === list.champion)
    ? list.champion
    : "";
  const next: DeckList = {
    ...list,
    legend: legend.name,
    champion,
    mainDeck: list.mainDeck.filter((e) => keep(e.name)),
    runes: list.runes.filter((e) => keep(e.name)),
    battlefields: list.battlefields.filter(keep),
  };
  if (list.sideboard === undefined) return next;
  return withSideboard(
    next,
    list.sideboard.filter((e) => keep(e.name)),
  );
}

export const setChampion = (list: DeckList, name: string): DeckList => ({
  ...list,
  champion: name,
});

export interface DeckCounts {
  /** Main Deck size with the Chosen Champion (103.3). */
  readonly main: number;
  readonly runes: number;
  readonly battlefields: number;
  /** Sideboard cards (Tournament Rules 403.3). */
  readonly sideboard: number;
}

/**
 * Texto do contador do Main Deck. O mínimo é 40 (103.3), então acima disso o deck segue legal:
 * "41/40" pareceria estouro, por isso vira "41 (min 40)".
 */
export function mainDeckCounterText(count: number): string {
  return count > MIN_MAIN_DECK_SIZE
    ? `${count} (min ${MIN_MAIN_DECK_SIZE})`
    : `${count}/${MIN_MAIN_DECK_SIZE}`;
}

export function deckCounts(list: DeckList): DeckCounts {
  return {
    main: sum(list.mainDeck) + (list.champion === "" ? 0 : 1),
    runes: sum(list.runes),
    battlefields: list.battlefields.length,
    sideboard: sum(list.sideboard ?? []),
  };
}

/** Main Deck cards per Energy cost, 0 to `CURVE_MAX_COST` (the last bar is "7+"); costless cards are left out. */
export function costCurve(list: DeckList, catalog: readonly CatalogSummary[]): number[] {
  const curve = Array.from<number>({ length: CURVE_MAX_COST + 1 }).fill(0);
  const entries = [
    ...list.mainDeck,
    ...(list.champion === "" ? [] : [{ name: list.champion, count: 1 }]),
  ];
  for (const { name, count } of entries) {
    const cost = catalog.find((c) => c.name === name)?.energyCost;
    if (cost === null || cost === undefined) continue;
    curve[Math.min(cost, CURVE_MAX_COST)]! += count;
  }
  return curve;
}

/** A domain chip in the deck builder filter bar. */
export type DomainFilter = Domain | "colorless";

/** Cards that carry the chosen domain; "colorless" keeps cards with no domain. */
export function filterByDomain<T extends CatalogSummary>(
  cards: readonly T[],
  domain: DomainFilter | null,
): T[] {
  if (domain === null) return [...cards];
  if (domain === "colorless") return cards.filter((card) => card.domains.length === 0);
  return cards.filter((card) => card.domains.includes(domain));
}

/** Domain chips worth showing for a candidate list: the Legend's domains with cards, then Colorless. */
export function catalogDomains(
  cards: readonly CatalogSummary[],
  legend: CatalogSummary | undefined,
): DomainFilter[] {
  if (legend === undefined) return [];
  const domains = legend.domains.filter((domain) =>
    cards.some((card) => card.domains.includes(domain)),
  );
  if (cards.some((card) => card.domains.length === 0)) domains.push("colorless" as Domain);
  return domains as DomainFilter[];
}

export interface DeckBreakdown {
  /** Main Deck cards, Chosen Champion included. */
  readonly total: number;
  readonly types: Readonly<Record<"unit" | "gear" | "spell", number>>;
  /** Copies per domain; a multi-domain card counts in each of its domains. */
  readonly domains: Readonly<Record<Domain | "colorless", number>>;
}

function mainDeckEntries(list: DeckList): DeckListEntry[] {
  return [...list.mainDeck, ...(list.champion === "" ? [] : [{ name: list.champion, count: 1 }])];
}

/** Main Deck composition by card type and domain, live for the deck panel. */
export function deckBreakdown(list: DeckList, catalog: readonly CatalogSummary[]): DeckBreakdown {
  const types = { unit: 0, gear: 0, spell: 0 };
  const domains = { fury: 0, calm: 0, mind: 0, body: 0, chaos: 0, order: 0, colorless: 0 };
  let total = 0;
  for (const { name, count } of mainDeckEntries(list)) {
    const card = catalog.find((entry) => entry.name === name);
    total += count;
    if (card === undefined) continue;
    if (card.type === "unit" || card.type === "gear" || card.type === "spell")
      types[card.type] += count;
    if (card.domains.length === 0) domains.colorless += count;
    else for (const domain of card.domains) domains[domain] += count;
  }
  return { total, types, domains };
}

/** Mean Energy cost of the Main Deck (costless cards left out); null when none has a cost. */
export function averageEnergyCost(
  list: DeckList,
  catalog: readonly CatalogSummary[],
): number | null {
  let sum = 0;
  let counted = 0;
  for (const { name, count } of mainDeckEntries(list)) {
    const cost = catalog.find((entry) => entry.name === name)?.energyCost;
    if (cost === null || cost === undefined) continue;
    sum += cost * count;
    counted += count;
  }
  return counted === 0 ? null : sum / counted;
}
