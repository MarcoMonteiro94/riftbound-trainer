/**
 * The decks the `/play` hub presents: the two real starters (#124/#106) plus
 * the saved decks that convert legally. Pure data for the server page; the
 * client component only renders it.
 */

import {
  DeckLegalityError,
  TOURNAMENT_DECKS,
  deckListToConfig,
  findCatalogCard,
  getCardCatalog,
  STARTER_DECKS,
  unsupportedCardCount,
  unsupportedCards,
  type DeckList,
  type UnsupportedCard,
} from "@/lib/sim/cards";
import type { SavedDeck } from "@/lib/db/decks";
import type { Domain } from "@/lib/sim/engine";

export type PlayDeckKind = "starter" | "tournament" | "saved" | "local";

export interface PlayDeckTournament {
  readonly event: string;
  readonly date: string;
  readonly endDate?: string;
  readonly placement: number;
  readonly players: number;
  readonly sourceUrl: string;
}

export interface PlayDeckView {
  readonly id: string;
  readonly name: string;
  readonly kind: PlayDeckKind;
  readonly legendName: string;
  /** Tournament decks only: event, date, placement, players and source. */
  readonly tournament?: PlayDeckTournament;
  readonly domains: readonly Domain[];
  /** Legend and Chosen Champion art, stacked as the deck cover. */
  readonly artUrls: readonly (string | null)[];
  readonly mainCount: number;
  readonly runeCount: number;
  readonly battlefieldCount: number;
  readonly unscriptedCount: number;
  /** The cards behind `unscriptedCount`, so the player can see which. */
  readonly unscriptedCards?: readonly UnsupportedCard[];
  /** A Draft (not legal) deck is listed but cannot be equipped or played. */
  readonly isLegal: boolean;
  /** English validation messages for an illegal deck (empty when legal). */
  readonly issues?: readonly string[];
  /** Main Deck copies without full rules support (#271). Saved decks only. */
  readonly unsupportedCount: number;
  /** Saved decks only: last update, epoch ms. */
  readonly updatedAt?: number;
  /** Saved decks only: the deck editor. */
  readonly editHref?: string;
}

export interface SavedPlayDeckInput {
  readonly id: string;
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
  readonly list: DeckList;
  readonly unscriptedCount: number;
  readonly unscriptedCards?: readonly UnsupportedCard[];
  readonly isLegal?: boolean;
  readonly issues?: readonly string[];
  readonly unsupportedCount?: number;
  readonly updatedAt?: number;
}

function artOf(name: string): string | null {
  return findCatalogCard(name)?.imageUrl ?? null;
}

function domainsOf(name: string): readonly Domain[] {
  return findCatalogCard(name)?.domains ?? [];
}

const sumCounts = (entries: readonly { count: number }[]) =>
  entries.reduce((total, entry) => total + entry.count, 0);

/** The two starters in their canonical order. */
export function playStarterDecks(): readonly PlayDeckView[] {
  return STARTER_DECKS.map((deck) => ({
    id: deck.id,
    name: deck.name,
    kind: "starter" as const,
    legendName: deck.legend,
    domains: domainsOf(deck.legend),
    artUrls: [artOf(deck.legend), artOf(deck.champion)],
    // The starter list already counts its 40 Main Deck cards, champion included.
    mainCount: sumCounts(deck.mainDeck),
    runeCount: sumCounts(deck.runes),
    battlefieldCount: deck.battlefields.length,
    unscriptedCount: 0,
    isLegal: true,
    issues: [],
    unsupportedCount: 0,
  }));
}

/** The eight tournament decks of the versioned catalog (#1231). */
export function playTournamentDecks(): readonly PlayDeckView[] {
  return TOURNAMENT_DECKS.map((deck) => ({
    id: deck.id,
    name: deck.name,
    kind: "tournament" as const,
    legendName: deck.legend,
    domains: domainsOf(deck.legend),
    artUrls: [artOf(deck.legend), artOf(deck.champion)],
    // The list keeps the Chosen Champion out of mainDeck; the match has 40 with it.
    mainCount: sumCounts(deck.mainDeck) + 1,
    runeCount: sumCounts(deck.runes),
    battlefieldCount: deck.battlefields.length,
    unscriptedCount: 0,
    isLegal: true,
    issues: [],
    unsupportedCount: 0,
    tournament: {
      event: deck.event,
      date: deck.date,
      ...(deck.endDate === undefined ? {} : { endDate: deck.endDate }),
      placement: deck.placement,
      players: deck.players,
      sourceUrl: deck.sourceUrl,
    },
  }));
}

export function savedPlayDeck(input: SavedPlayDeckInput): PlayDeckView {
  return {
    id: input.id,
    name: input.name,
    kind: "saved",
    legendName: input.legend,
    domains: domainsOf(input.legend),
    artUrls: [artOf(input.legend), artOf(input.champion)],
    // A draft may not have its Chosen Champion yet.
    mainCount: sumCounts(input.list.mainDeck) + (input.list.champion === "" ? 0 : 1),
    runeCount: sumCounts(input.list.runes),
    battlefieldCount: input.list.battlefields.length,
    unscriptedCount: input.unscriptedCount,
    ...(input.unscriptedCards?.length ? { unscriptedCards: input.unscriptedCards } : {}),
    isLegal: input.isLegal ?? true,
    issues: input.issues ?? [],
    unsupportedCount: input.unsupportedCount ?? 0,
    ...(input.updatedAt === undefined ? {} : { updatedAt: input.updatedAt }),
    editHref: `/decks/${input.id}`,
  };
}

/**
 * Every saved deck as a view, Draft ones included: `/decks` and `/play` list the
 * same set. A deck that does not convert to a match config is a Draft too.
 */
export function savedDeckViews(
  saved: readonly (SavedDeck & { readonly unsupportedCount?: number })[],
): readonly PlayDeckView[] {
  const catalog = getCardCatalog();
  return saved.map((deck) => {
    const { id, name, legend, champion, list, updatedAt } = deck;
    const unsupportedCount = unsupportedCardCount(list, catalog, "main");
    let unscriptedCount = 0;
    let isLegal = deck.isLegal;
    let issues: readonly string[] = [];
    try {
      unscriptedCount = deckListToConfig(list, catalog).unscriptedCount;
    } catch (error) {
      if (!(error instanceof DeckLegalityError)) throw error;
      isLegal = false;
      issues = error.issues.map((issue) => issue.message);
    }
    return savedPlayDeck({
      id,
      name,
      legend,
      champion,
      list,
      unscriptedCount,
      unscriptedCards: unscriptedCount > 0 ? unsupportedCards(list, catalog) : [],
      isLegal,
      issues,
      unsupportedCount,
      updatedAt: updatedAt.getTime(),
    });
  });
}

/** The minimal shape of a local draft (`LocalDeckRecord`), so this module stays free of client storage. */
export interface LocalPlayDeckInput {
  readonly id: string;
  readonly name: string;
  readonly list: DeckList;
}

/**
 * The local drafts, the illegal ones included: like saved decks, they are listed
 * with what is missing and cannot start a match.
 */
export function localPlayDecks(records: readonly LocalPlayDeckInput[]): readonly PlayDeckView[] {
  const catalog = getCardCatalog();
  return records.map(({ id, name, list }) => {
    let unscriptedCount = 0;
    let issues: readonly string[] = [];
    try {
      unscriptedCount = deckListToConfig(list, catalog).unscriptedCount;
    } catch (error) {
      if (!(error instanceof DeckLegalityError)) throw error;
      issues = error.issues.map((issue) => issue.message);
    }
    return {
      ...savedPlayDeck({
        id,
        name,
        legend: list.legend,
        champion: list.champion,
        list,
        unscriptedCount,
        unscriptedCards: unscriptedCount > 0 ? unsupportedCards(list, catalog) : [],
        isLegal: issues.length === 0,
        issues,
      }),
      kind: "local" as const,
      editHref: `/decks/local/${id}`,
    };
  });
}
