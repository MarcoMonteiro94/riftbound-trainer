/**
 * Detalhes por partida para a futura área de estatísticas do meta (#1282):
 * quem jogou primeiro, número de turnos, placar final, battlefields usados,
 * snapshot da lista por assento (Main Deck, runas e battlefields com cópias) e
 * as mãos do setup (oferecida, devolvida no mulligan e mantida).
 *
 * Tudo é derivado do estado final e dos intents reais do servidor. A parte do
 * setup é reconstruída do config + prefixo do log até o início do jogo, usando
 * o engine puro. Nunca há dado do cliente, e estes campos não aparecem em
 * nenhuma API pública: só gravação e consultas internas de agregação.
 */
import {
  applyIntent,
  createGame,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameConfigInput,
  type GameState,
  type Intent,
  type Seat,
} from "@/lib/sim/engine";
import type { DeckList } from "@/lib/sim/cards/deck-list";

export const MATCH_DECK_SECTIONS = ["main", "rune", "battlefield"] as const;
export type MatchDeckSection = (typeof MATCH_DECK_SECTIONS)[number];

export interface MatchDeckCard {
  readonly section: MatchDeckSection;
  readonly cardName: string;
  readonly copies: number;
}

export interface MatchHistoryDetailsInput {
  readonly matchId: string;
  readonly firstPlayer: Seat;
  readonly turns: number;
  readonly p1Score: number;
  readonly p2Score: number;
  readonly p1Battlefield: string | null;
  readonly p2Battlefield: string | null;
  readonly p1OpeningHand: readonly string[] | null;
  readonly p2OpeningHand: readonly string[] | null;
  readonly p1MulliganReturned: readonly string[] | null;
  readonly p2MulliganReturned: readonly string[] | null;
  readonly p1HandKept: readonly string[] | null;
  readonly p2HandKept: readonly string[] | null;
  readonly p1DeckCards: readonly MatchDeckCard[];
  readonly p2DeckCards: readonly MatchDeckCard[];
}

export interface MatchHistoryDetailsRecord extends MatchHistoryDetailsInput {
  readonly recordedAt: number;
}

export interface DeriveMatchHistoryDetailsInput {
  readonly matchId: string;
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
  readonly intents: readonly Intent[];
  readonly state: GameState;
  readonly deckLists: Readonly<Record<Seat, DeckList>>;
}

const SECTION_ORDER: Readonly<Record<MatchDeckSection, number>> = {
  main: 0,
  rune: 1,
  battlefield: 2,
};

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isSeat(value: unknown): value is Seat {
  return value === "p1" || value === "p2";
}

function validateHand(field: string, value: readonly string[] | null): void {
  if (value === null) return;
  if (!Array.isArray(value) || value.some((name) => !nonEmpty(name))) {
    throw new Error(`${field} must be null or an array of non-empty card names`);
  }
}

function validateDeckCards(field: string, cards: readonly MatchDeckCard[]): void {
  if (!Array.isArray(cards)) throw new Error(`${field} must be an array`);
  const keys = new Set<string>();
  for (const card of cards) {
    if (!MATCH_DECK_SECTIONS.includes(card.section)) {
      throw new Error(`${field} has an invalid section`);
    }
    if (!nonEmpty(card.cardName)) throw new Error(`${field} has an empty card name`);
    if (!Number.isInteger(card.copies) || card.copies < 1 || card.copies > 99) {
      throw new Error(`${field} copies must be between 1 and 99`);
    }
    const key = `${card.section}\u0000${card.cardName}`;
    if (keys.has(key)) throw new Error(`${field} repeats ${card.section}/${card.cardName}`);
    keys.add(key);
  }
}

/** Validates the invariants mirrored by the `match_history` / deck cards checks. */
export function validateMatchHistoryDetailsInput(input: MatchHistoryDetailsInput): void {
  if (!nonEmpty(input.matchId)) throw new Error("matchId is required");
  if (!isSeat(input.firstPlayer)) throw new Error("firstPlayer is invalid");
  if (!Number.isInteger(input.turns) || input.turns < 0) {
    throw new Error("turns must be a non-negative integer");
  }
  for (const [field, value] of [
    ["p1Score", input.p1Score],
    ["p2Score", input.p2Score],
  ] as const) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`${field} must be a non-negative integer`);
    }
  }
  for (const [field, value] of [
    ["p1Battlefield", input.p1Battlefield],
    ["p2Battlefield", input.p2Battlefield],
  ] as const) {
    if (value !== null && !nonEmpty(value)) throw new Error(`${field} must not be empty`);
  }
  validateHand("p1OpeningHand", input.p1OpeningHand);
  validateHand("p2OpeningHand", input.p2OpeningHand);
  validateHand("p1MulliganReturned", input.p1MulliganReturned);
  validateHand("p2MulliganReturned", input.p2MulliganReturned);
  validateHand("p1HandKept", input.p1HandKept);
  validateHand("p2HandKept", input.p2HandKept);
  validateDeckCards("p1DeckCards", input.p1DeckCards);
  validateDeckCards("p2DeckCards", input.p2DeckCards);
}

/** Snapshot consultável da lista do assento: Main Deck, runas e battlefields. */
export function deckCardsFromList(list: DeckList): MatchDeckCard[] {
  const cards = new Map<string, { section: MatchDeckSection; cardName: string; copies: number }>();
  const add = (section: MatchDeckSection, cardName: string, copies: number): void => {
    if (!Number.isInteger(copies) || copies <= 0) return;
    const key = `${section}\u0000${cardName}`;
    const existing = cards.get(key);
    if (existing === undefined) cards.set(key, { section, cardName, copies });
    else existing.copies += copies;
  };
  for (const entry of list.mainDeck) add("main", entry.name, entry.count);
  for (const entry of list.runes) add("rune", entry.name, entry.count);
  for (const name of list.battlefields) add("battlefield", name, 1);
  return [...cards.values()].sort((a, b) => {
    const bySection = SECTION_ORDER[a.section] - SECTION_ORDER[b.section];
    if (bySection !== 0) return bySection;
    return compareText(a.cardName, b.cardName);
  });
}

function namesOf(
  state: GameState,
  defs: CardDefinitionMap,
  ids: readonly CardInstanceId[],
): string[] {
  return ids.map((id) => {
    const card = state.cards[id];
    const def = card === undefined ? undefined : defs[card.defId];
    if (def === undefined) throw new Error(`Unknown card ${String(id)} in match setup`);
    return def.name;
  });
}

function handNames(state: GameState, defs: CardDefinitionMap): Record<Seat, readonly string[]> {
  return {
    p1: namesOf(state, defs, state.players.p1.hand),
    p2: namesOf(state, defs, state.players.p2.hand),
  };
}

function battlefieldName(state: GameState, defs: CardDefinitionMap, owner: Seat): string | null {
  const battlefield = state.battlefields.find((candidate) => candidate.owner === owner);
  if (battlefield === undefined) return null;
  const card = state.cards[battlefield.card];
  const def = card === undefined ? undefined : defs[card.defId];
  return def?.name ?? null;
}

/**
 * Derives the per-match details from the authoritative final state, the
 * canonical intent log (only the setup prefix is replayed) and the frozen deck
 * lists of both seats.
 */
export function deriveMatchHistoryDetails(
  input: DeriveMatchHistoryDetailsInput,
): MatchHistoryDetailsInput {
  const { matchId, config, defs, intents, state, deckLists } = input;

  let setup = createGame(config, defs);
  let opening = setup.turn.phase === "mulligan" ? handNames(setup, defs) : null;
  const returned: Record<Seat, readonly string[] | null> = { p1: null, p2: null };
  let kept: Record<Seat, readonly string[]> | null = null;

  for (const intent of intents) {
    const before = setup;
    const next = applyIntent(before, intent, defs).state;
    if (opening === null && next.turn.phase === "mulligan") {
      opening = handNames(next, defs);
    }
    if (intent.type === "mulligan") {
      returned[intent.seat] = namesOf(before, defs, intent.cardIds);
    }
    if (next.turn.phase === "ready" && kept === null) {
      kept = handNames(next, defs);
    }
    if (next.status.kind === "playing") {
      if (kept === null) kept = handNames(before, defs);
      if (opening === null) opening = kept;
      break;
    }
    setup = next;
    if (next.status.kind === "finished") break;
  }

  const details: MatchHistoryDetailsInput = {
    matchId,
    firstPlayer: state.turn.firstPlayer,
    turns: state.turn.number,
    p1Score: state.players.p1.points,
    p2Score: state.players.p2.points,
    p1Battlefield: battlefieldName(state, defs, "p1"),
    p2Battlefield: battlefieldName(state, defs, "p2"),
    p1OpeningHand: opening?.p1 ?? null,
    p2OpeningHand: opening?.p2 ?? null,
    p1MulliganReturned: returned.p1,
    p2MulliganReturned: returned.p2,
    p1HandKept: kept?.p1 ?? null,
    p2HandKept: kept?.p2 ?? null,
    p1DeckCards: deckCardsFromList(deckLists.p1),
    p2DeckCards: deckCardsFromList(deckLists.p2),
  };
  validateMatchHistoryDetailsInput(details);
  return details;
}
