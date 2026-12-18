/**
 * Read-only data for the landing page (`/`), derived from the real catalog and
 * the two starter decks. Pure: the page passes the day number in for the
 * deterministic "Card of the day" rotation.
 */

import { playPracticeHref } from "@/app/play/equipped-deck";
import { DOMAINS, type Domain } from "@/lib/sim/engine";
import {
  findCatalogCard,
  libraryCardCount,
  STARTER_DECKS,
  type CatalogCard,
  type StarterDeck,
} from "@/lib/sim/cards";

export interface LandingStats {
  readonly cards: number;
  readonly starters: number;
  readonly domains: number;
}

export interface StarterShowcase {
  readonly id: string;
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
  readonly domains: readonly Domain[];
  readonly mainCount: number;
  readonly runeCount: number;
  readonly battlefieldCount: number;
  readonly covers: readonly CatalogCard[];
}

export interface DeckPreviewRow {
  readonly name: string;
  readonly count: number;
  readonly card: CatalogCard;
}

/** Real catalog cards used in the landing compositions. */
export const STARTER_COVERS: Readonly<Record<string, readonly string[]>> = {
  annie: ["Annie - Dark Child", "Incinerate", "Pouty Poro"],
  garen: ["Garen - Might of Demacia", "Vanguard Sergeant", "Confront"],
};

export const ARCHIVE_FEATURED_NAMES = [
  "Annie - Dark Child",
  "Incinerate",
  "Tibbers",
  "Garen - Might of Demacia",
  "Vanguard Sergeant",
  "Confront",
] as const;

export const LIBRARY_PREVIEW_NAMES = ["Pouty Poro", "Incinerate", "Flash", "Firestorm"] as const;

export const SPOTLIGHT_ROTATION = [
  "Incinerate",
  "Tibbers",
  "Firestorm",
  "Vanguard Sergeant",
  "Confront",
  "Gust",
  "Disintegrate",
  "Pouty Poro",
] as const;

const DECK_PREVIEW_NAMES = ["Incinerate", "Pouty Poro", "Flash", "Tibbers"] as const;

function requireCard(name: string): CatalogCard {
  const card = findCatalogCard(name);
  if (card === undefined) throw new Error(`landing card "${name}" is not in the catalog`);
  return card;
}

function requireCards(names: readonly string[]): CatalogCard[] {
  return names.map(requireCard);
}

export function landingStats(cards: readonly CatalogCard[]): LandingStats {
  return {
    cards: libraryCardCount(cards),
    starters: STARTER_DECKS.length,
    domains: DOMAINS.length,
  };
}

/** The starter decks with their real covers, domains and card counts. */
export function starterShowcases(): StarterShowcase[] {
  return STARTER_DECKS.map((deck) => {
    const covers = STARTER_COVERS[deck.id];
    if (covers === undefined) throw new Error(`no landing covers for starter "${deck.id}"`);
    const legend = requireCard(deck.legend);
    return {
      id: deck.id,
      name: deck.name,
      legend: deck.legend,
      champion: deck.champion,
      domains: legend.domains,
      mainCount: deck.mainDeck.reduce((sum, entry) => sum + entry.count, 0),
      runeCount: deck.runes.reduce((sum, entry) => sum + entry.count, 0),
      battlefieldCount: deck.battlefields.length,
      covers: requireCards(covers),
    };
  });
}

/** Each starter card starts a bot match with that starter as Player 1 (#817). */
export function starterPracticeHref(starterId: string): string {
  return playPracticeHref({ opponent: "bot", equippedId: starterId });
}

export function archiveFeatured(): CatalogCard[] {
  return requireCards(ARCHIVE_FEATURED_NAMES);
}

export function libraryPreview(): CatalogCard[] {
  return requireCards(LIBRARY_PREVIEW_NAMES);
}

/** Deterministic rotation: the same UTC day always shows the same real card. */
export function spotlightCard(dayIndex: number): CatalogCard {
  const length = SPOTLIGHT_ROTATION.length;
  const index = ((Math.trunc(dayIndex) % length) + length) % length;
  return requireCard(SPOTLIGHT_ROTATION[index]!);
}

/** The spotlight for the current UTC day (used by the server-rendered landing). */
export function spotlightForToday(): CatalogCard {
  return spotlightCard(Math.floor(Date.now() / 86_400_000));
}

/** Energy curve (0..6, 7+) of a starter deck's Main Deck (the Chosen Champion is one of its entries). */
export function deckCurve(deck: StarterDeck): number[] {
  const curve = Array.from({ length: 8 }, () => 0);
  const names: string[] = [];
  for (const entry of deck.mainDeck) {
    for (let i = 0; i < entry.count; i += 1) names.push(entry.name);
  }
  for (const name of names) {
    const card = requireCard(name);
    const bucket = Math.min(card.energyCost ?? 0, 7);
    curve[bucket] = (curve[bucket] ?? 0) + 1;
  }
  return curve;
}

export function deckPreviewRows(deck: StarterDeck): DeckPreviewRow[] {
  const byName = new Map(deck.mainDeck.map((entry) => [entry.name, entry]));
  const preferred = DECK_PREVIEW_NAMES.flatMap((name) => {
    const entry = byName.get(name);
    return entry === undefined ? [] : [entry];
  });
  const rows = preferred.length >= 4 ? preferred.slice(0, 4) : deck.mainDeck.slice(0, 4);
  return rows.map((entry) => ({
    name: entry.name,
    count: entry.count,
    card: requireCard(entry.name),
  }));
}
