import { expect } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  IllegalIntentError,
  legalIntents,
  moveCard,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { scenario } from "../harness";

export const def = (name: string): CardDefinition =>
  toCardDefinition(findCatalogCard(name)!, CARD_OVERRIDES, {});

export const free = (name: string): CardDefinition => ({
  ...def(name),
  energyCost: 0,
  powerCost: [],
});

export const defsOf = (...cards: readonly CardDefinition[]): CardDefinitionMap =>
  Object.fromEntries(cards.map((card) => [card.id, card]));

export const rune = def("Calm Rune");

export function makeGame(
  setup: Parameters<typeof scenario>[0],
  definitions: CardDefinitionMap,
  extraScripts: readonly unknown[] = [],
) {
  return scenario(setup, definitions, [...CARD_SCRIPT_MODULES, ...extraScripts]);
}

export type Game = ReturnType<typeof makeGame>;

export const baseOf = (game: Game, seat: Seat): readonly CardInstanceId[] =>
  game.state.players[seat].base;
export const handOf = (game: Game, seat: Seat): readonly CardInstanceId[] =>
  game.state.players[seat].hand;
export const trashOf = (game: Game, seat: Seat): readonly CardInstanceId[] =>
  game.state.players[seat].trash;
export const namesOf = (game: Game, ids: readonly CardInstanceId[]) =>
  ids.map((id) => game.state.cards[id]?.defId);
export const namedIn = (
  game: Game,
  seat: Seat,
  zone: "base" | "hand" | "trash" | "legendZone",
  defId: string,
): CardInstanceId[] =>
  game.state.players[seat][zone].filter((id) => game.state.cards[id]?.defId === defId);

export function toBattlefield(game: Game, id: CardInstanceId, index = 0) {
  game.edit((draft) => {
    moveCard(draft, id, { zone: "battlefield", battlefield: index, slot: "units" });
  });
}

export function placeAt(game: Game, index: 0 | 1, seat: Seat, ids: readonly CardInstanceId[]) {
  game.edit((draft) => {
    for (const side of ["p1", "p2"] as const) {
      draft.players[side].base = draft.players[side].base.filter((id) => !ids.includes(id));
    }
    draft.battlefields[index]!.units.push(...ids);
    draft.battlefields[index]!.controller = seat;
  });
}

export function toTrash(game: Game, id: CardInstanceId, seat: Seat) {
  game.edit((draft) => {
    moveCard(draft, id, { zone: "trash", seat });
  });
}

/** The options of a pending `chooseObjects` decision. */
export function optionsOf(game: Game): readonly string[] {
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "chooseObjects" });
  return decision.options as readonly string[];
}

/** Passes Priority until the Chain is empty: every trigger put on it resolves. */
export function resolveAll(game: Game) {
  for (let guard = 0; guard < 30 && game.state.chain.items.length > 0; guard++) {
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
  }
  expect(game.state.chain.items).toHaveLength(0);
}

/** Passes Priority until the Chain is empty or a player has to answer a decision. */
export function settle(game: Game) {
  for (let guard = 0; guard < 30 && game.state.chain.items.length > 0; guard++) {
    if (game.state.pendingDecision !== null) return;
    game.passBoth();
  }
}

/** Plays `defId`, answers the decisions in order, and resolves the Chain. */
export function cast(game: Game, defId: string, answers: unknown[] = []) {
  game.play(defId);
  for (const answer of answers) if (game.state.pendingDecision) game.decide(answer);
  resolveAll(game);
}

/** The `decide` intents `legalIntents` offers the deciding seat now. */
export function decideOffers(state: GameState, defs: CardDefinitionMap) {
  return legalIntents(state, state.pendingDecision!.seat, defs).filter(
    (intent): intent is Extract<IntentInput, { type: "decide" }> => intent.type === "decide",
  );
}

/** Answers the pending decision the way `legalIntents` offers it. */
export function answer(game: Game, value: boolean | string[]) {
  const key = (answer: unknown) =>
    JSON.stringify(Array.isArray(answer) ? [...answer].sort() : answer);
  const offer = decideOffers(game.state, game.defs).find(
    (intent) => key(intent.answer) === key(value),
  );
  if (!offer) throw new Error(`No legal answer ${JSON.stringify(value)}`);
  return game.apply(offer);
}

/** Moves p1's ready `attackerIds` from its Base to battlefield `index` held by p2. */
export function attack(game: Game, attackerIds: readonly CardInstanceId[], index = 0) {
  const field = game.state.battlefields[index]!.card;
  game.edit((draft) => {
    draft.battlefields[index]!.controller = "p2";
  });
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [...attackerIds],
    destination: { kind: "battlefield", id: field },
  });
}

/** p1 moves `unitIds` to the open first battlefield and passes Focus to conquer it. */
export function conquerWith(game: Game, unitIds: readonly CardInstanceId[], index = 0) {
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [...unitIds],
    destination: { kind: "battlefield", id: game.state.battlefields[index]!.card },
  });
  game.apply({ type: "passFocus", seat: "p1" });
  game.apply({ type: "passFocus", seat: "p2" });
}

export function rejectionOf(run: () => unknown): { code: string; message: string } {
  try {
    run();
  } catch (error) {
    if (error instanceof IllegalIntentError) return error;
    throw error;
  }
  throw new Error("The intent was accepted");
}

/** Turns it into p2's turn with p1 holding Priority, so only the timing is in question. */
export function opponentsTurn(game: Game) {
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p1";
  });
}

/** A script-local "Kill a unit." spell for scenarios that need a death. */
export const execute = (): CardDefinition => ({
  id: "execute",
  name: "execute",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
});

export const EXECUTE_SCRIPT = {
  name: "execute",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "kill", target: { bound: "unit" } },
    ],
  },
};
