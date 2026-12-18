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
  validateDeck,
  type CatalogCard,
  type ConvertedDeck,
  type DeckIssue,
  type DeckList,
} from "@/lib/sim/cards";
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
}

export function publicDeckSummary(list: DeckList, name: string): PublicDeckSummary {
  return { name, legend: list.legend, champion: list.champion };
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
  let name: string;

  switch (choice.kind) {
    case "starter": {
      const starter = starterDeckList(choice.id);
      rawList = starter.list;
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
      name = saved.name;
      break;
    }
    case "list": {
      rawList = choice.list;
      name = options.deckName ?? "Custom deck";
      break;
    }
    default: {
      const unreachable: never = choice;
      throw new DeckChoiceError(`Unknown deck choice ${JSON.stringify(unreachable)}`);
    }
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
  return {
    choice,
    name,
    list,
    ...converted,
    summary: publicDeckSummary(list, name),
  };
}
