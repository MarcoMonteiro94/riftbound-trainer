/**
 * Decks no servidor online (F7 D8, seção 7 de docs/online-architecture.md).
 *
 * `DeckChoice` vira `DeckList` → `validateDeck` → `deckListToConfig`, com
 * resumo público só de nome/legenda/campeão (nunca a lista). O deck salvo vem
 * por callback (`getSavedDeck`); a ligação com o banco fica para a I3/I5.
 */

import {
  DeckLegalityError,
  STARTER_DECKS,
  deckListSchema,
  deckListToConfig,
  getCardCatalog,
  validateCardArts,
  validateDeck,
  type CardArtMap,
  type CatalogCard,
  type ConvertedDeck,
  type DeckIssue,
  type DeckList,
} from "@/lib/sim/cards";
import { normalizeSeatCosmetics, type SeatCosmetics } from "@/lib/cosmetics";
import type { CardDefinitionMap, DeckConfig } from "@/lib/sim/engine";
import type { DeckChoice } from "./protocol";

/** Expected `invalid_deck` failure with English messages for the player/log. */
export class DeckChoiceError extends Error {
  readonly code = "invalid_deck" as const;
  readonly issues: readonly DeckIssue[];

  constructor(message: string, issues: readonly DeckIssue[] = []) {
    super(message);
    this.name = "DeckChoiceError";
    this.issues = issues;
  }
}

/** A saved deck returned by the `getSavedDeck` callback (DB comes in I3/I5). */
export interface SavedDeck {
  readonly name: string;
  readonly list: DeckList;
  readonly cardArts?: CardArtMap;
}

export type GetSavedDeck = (
  id: string,
  ownerId?: string,
) => SavedDeck | null | undefined | Promise<SavedDeck | null | undefined>;

export interface ResolveDeckOptions {
  readonly catalog?: readonly CatalogCard[];
  /** Lookup for `saved` choices; absent without a database. */
  readonly getSavedDeck?: GetSavedDeck;
  /** Owner filter ready for accounts (a deck of another owner is not exposed). */
  readonly ownerId?: string;
  /** Public name for a `list` choice (default "Custom deck"). */
  readonly deckName?: string;
}

/** Public deck summary sent to the other seat/lobby (`SeatView.deck`). */
export interface PublicDeckSummary {
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
}

export interface ResolvedDeck extends ConvertedDeck {
  readonly choice: DeckChoice;
  readonly name: string;
  readonly list: DeckList;
  readonly config: DeckConfig;
  readonly defs: CardDefinitionMap;
  readonly summary: PublicDeckSummary;
  /** Cosméticos do assento (validados por enum; fallback Archive Gold). */
  readonly cosmetics: SeatCosmetics;
  /** Alt art validada do deck (nome → riftbound_id oficial). */
  readonly cardArts: CardArtMap;
}

export const DECK_SOURCES = ["starter", "saved", "custom"] as const;
export type DeckSource = (typeof DECK_SOURCES)[number];

/**
 * Snapshot do deck por assento para o histórico de partidas (#1046): origem,
 * id do deck salvo e resumo público no momento da partida. Fica gravado no
 * match/sala para sobreviver a reidratação, rename ou delete do deck.
 */
export interface DeckMeta {
  readonly source: DeckSource;
  readonly deckId: string | null;
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
}

export function publicDeckSummary(list: DeckList, name: string): PublicDeckSummary {
  return { name, legend: list.legend, champion: list.champion };
}

/** Builds the persisted deck snapshot from a resolved deck choice. */
export function deckMetaFromResolved(deck: ResolvedDeck): DeckMeta {
  return {
    source: deck.choice.kind === "list" ? "custom" : deck.choice.kind,
    deckId: deck.choice.kind === "saved" ? deck.choice.id : null,
    name: deck.name,
    legend: deck.summary.legend,
    champion: deck.summary.champion,
  };
}

/** Bounds for a `list` choice (matches the wire limits in protocol.ts). */
export const MAX_DECK_LIST_ENTRIES = 200;
export const MAX_DECK_LIST_BATTLEFIELDS = 10;
export const MAX_DECK_LIST_COPIES = 99;
export const MAX_DECK_LIST_NAME_LENGTH = 120;

/** Plain-language limit errors for a raw list choice, before the full Zod parse. */
function listLimitError(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const entries = (key: string, max: number): boolean =>
    Array.isArray(record[key]) && record[key].length > max;
  if (entries("mainDeck", MAX_DECK_LIST_ENTRIES)) return "the Main Deck list has too many entries";
  if (entries("runes", MAX_DECK_LIST_ENTRIES)) return "the Rune Deck list has too many entries";
  if (entries("sideboard", MAX_DECK_LIST_ENTRIES)) return "the sideboard list has too many entries";
  if (Array.isArray(record.battlefields) && record.battlefields.length > MAX_DECK_LIST_BATTLEFIELDS)
    return "the Battlefield list has too many entries";
  for (const key of ["legend", "champion"]) {
    const value = record[key];
    if (typeof value === "string" && value.length > MAX_DECK_LIST_NAME_LENGTH)
      return `${key} is too long`;
  }
  for (const key of ["mainDeck", "runes", "sideboard"]) {
    const value = record[key];
    if (!Array.isArray(value)) continue;
    for (const entry of value) {
      if (typeof entry !== "object" || entry === null) continue;
      const item = entry as Record<string, unknown>;
      if (typeof item.name === "string" && item.name.length > MAX_DECK_LIST_NAME_LENGTH)
        return "a card name is too long";
      if (typeof item.count === "number" && item.count > MAX_DECK_LIST_COPIES)
        return "a card count is too high";
    }
  }
  if (
    Array.isArray(record.battlefields) &&
    record.battlefields.some(
      (name) => typeof name === "string" && name.length > MAX_DECK_LIST_NAME_LENGTH,
    )
  )
    return "a Battlefield name is too long";
  return null;
}

function starterDeckList(id: "annie" | "garen"): {
  readonly name: string;
  readonly list: DeckList;
} {
  const deck = STARTER_DECKS.find((candidate) => candidate.id === id);
  if (deck === undefined) throw new DeckChoiceError(`Unknown starter deck "${String(id)}"`);
  return {
    name: deck.name,
    list: {
      legend: deck.legend,
      champion: deck.champion,
      mainDeck: deck.mainDeck,
      runes: deck.runes,
      battlefields: deck.battlefields,
      ...(deck.sideboard === undefined ? {} : { sideboard: deck.sideboard }),
    },
  };
}

/**
 * Resolve a `DeckChoice` into a validated `DeckList`, its `DeckConfig`, the
 * match definitions it needs and its public summary. Any failure throws
 * `DeckChoiceError` with `code: "invalid_deck"` and English messages.
 */
export async function resolveDeckChoice(
  choice: DeckChoice,
  options: ResolveDeckOptions = {},
): Promise<ResolvedDeck> {
  const catalog = options.catalog ?? getCardCatalog();
  let rawList: unknown;
  let rawCardArts: unknown;
  let name: string;

  switch (choice.kind) {
    case "starter": {
      const starter = starterDeckList(choice.id);
      rawList = starter.list;
      rawCardArts = choice.cardArts;
      name = starter.name;
      break;
    }
    case "saved": {
      if (options.getSavedDeck === undefined) {
        throw new DeckChoiceError("Saved decks need the database");
      }
      const saved = await options.getSavedDeck(choice.id, options.ownerId);
      if (saved === null || saved === undefined) {
        throw new DeckChoiceError(`Saved deck "${choice.id}" was not found`);
      }
      rawList = saved.list;
      rawCardArts = choice.cardArts ?? saved.cardArts;
      name = saved.name;
      break;
    }
    case "list": {
      rawList = choice.list;
      rawCardArts = choice.cardArts;
      name = options.deckName ?? "Custom deck";
      break;
    }
    default: {
      const unreachable: never = choice;
      throw new DeckChoiceError(`Unknown deck choice ${JSON.stringify(unreachable)}`);
    }
  }

  if (choice.kind === "list") {
    const limit = listLimitError(rawList);
    if (limit !== null) throw new DeckChoiceError(`Invalid deck: ${limit}`);
  }
  const parsed = deckListSchema.safeParse(rawList);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new DeckChoiceError(`Invalid deck: ${detail}`);
  }
  const list = parsed.data;
  const issues = validateDeck(list, catalog);
  if (issues.length > 0) {
    throw new DeckChoiceError(issues.map((issue) => issue.message).join(" "), issues);
  }
  let converted: ConvertedDeck;
  try {
    converted = deckListToConfig(list, catalog);
  } catch (error) {
    if (error instanceof DeckLegalityError) {
      throw new DeckChoiceError(error.message, error.issues);
    }
    throw error;
  }
  const arts = validateCardArts(rawCardArts, list, catalog);
  if (!arts.ok) throw new DeckChoiceError(`Invalid deck: ${arts.error}`);
  return {
    choice,
    name,
    list,
    ...converted,
    summary: publicDeckSummary(list, name),
    cosmetics: normalizeSeatCosmetics(choice.cosmetics),
    cardArts: arts.cardArts,
  };
}
