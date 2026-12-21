import { expect } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { TOKEN_DEFINITIONS } from "@/lib/sim/cards/tokens";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import {
  IllegalIntentError,
  legalIntents,
  moveAttachmentsWith,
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

export const defsOf = (...cards: readonly CardDefinition[]): CardDefinitionMap => ({
  ...TOKEN_DEFINITIONS,
  ...Object.fromEntries(cards.map((card) => [card.id, card])),
});

export const rune = def("Fury Rune");
export const chaosRune = def("Chaos Rune");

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

export const namedIn = (
  game: Game,
  seat: Seat,
  zone: "base" | "hand" | "trash" | "legendZone" | "banishment" | "mainDeck" | "runeDeck",
  defId: string,
): CardInstanceId[] =>
  game.state.players[seat][zone].filter((id) => game.state.cards[id]?.defId === defId);

export const field = (game: Game, index: 0 | 1) => game.state.battlefields[index]!;

export function placeAt(game: Game, index: 0 | 1, seat: Seat, ids: readonly CardInstanceId[]) {
  game.edit((draft) => {
    for (const side of ["p1", "p2"] as const) {
      draft.players[side].base = draft.players[side].base.filter((id) => !ids.includes(id));
    }
    draft.battlefields[index]!.units.push(...ids);
    draft.battlefields[index]!.controller = seat;
    draft.cards[draft.battlefields[index]!.card]!.controller = seat;
    for (const id of ids) moveAttachmentsWith(draft, id);
  });
}

export function toBattlefield(game: Game, id: CardInstanceId, index: 0 | 1 = 0) {
  placeAt(game, index, game.state.cards[id]!.controller, [id]);
}

export function toBase(game: Game, id: CardInstanceId) {
  game.edit((draft) => {
    moveCard(draft, id, { zone: "base", seat: draft.cards[id]!.controller });
  });
}

/** Turns battlefield `index` into the printed card `name`, owned/controlled by `controller`. */
export function becomeField(
  game: Game,
  index: 0 | 1,
  name: string,
  controller: Seat | null = null,
) {
  const card = game.state.battlefields[index]!.card;
  game.edit((draft) => {
    draft.cards[card]!.defId = def(name).id;
    draft.battlefields[index]!.controller = controller;
    if (controller !== null) draft.cards[card]!.controller = controller;
  });
}

/** The options of a pending `chooseObjects` decision. */
export function optionsOf(game: Game): readonly CardInstanceId[] {
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "chooseObjects" });
  return decision.options as readonly CardInstanceId[];
}

/** Passes Priority until the Chain is empty: every trigger put on it resolves. */
export function resolveAll(game: Game) {
  for (let guard = 0; guard < 40 && game.state.chain.items.length > 0; guard++) {
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
  }
  expect(game.state.chain.items).toHaveLength(0);
}

/** Passes Priority until the Chain is empty or a player has to answer a decision. */
export function settle(game: Game) {
  for (let guard = 0; guard < 40 && game.state.chain.items.length > 0; guard++) {
    if (game.state.pendingDecision !== null) return;
    game.passBoth();
  }
}

/** Answers pending object/mode decisions in order until the chain settles. */
export function settleWith(
  game: Game,
  pick: (options: readonly CardInstanceId[]) => readonly CardInstanceId[],
) {
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") game.decide([...pick(optionsOf(game))]);
      else if (decision.kind === "yesNo") game.decide(true);
      else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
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

export function rejectionOf(run: () => unknown): { code: string; message: string } {
  try {
    run();
  } catch (error) {
    if (error instanceof IllegalIntentError) return error;
    throw error;
  }
  throw new Error("The intent was accepted");
}

/** Moves p1's ready `attackerIds` from its Base to battlefield `index`, held by p2. */
export function attack(game: Game, attackerIds: readonly CardInstanceId[], index = 0) {
  const card = game.state.battlefields[index]!.card;
  game.edit((draft) => {
    draft.battlefields[index]!.controller = "p2";
    draft.cards[card]!.controller = "p2";
  });
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [...attackerIds],
    destination: { kind: "battlefield", id: card },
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

/** Turns it into p2's turn with p1 holding Priority, so only the timing is in question. */
export function opponentsTurn(game: Game) {
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p1";
  });
}

/** The single id in `ids` (fails loudly when the count is not one). */
export function only(
  game: Game,
  seat: Seat,
  zone: "base" | "hand" | "trash" | "legendZone" | "banishment" | "mainDeck",
  defId: string,
): CardInstanceId {
  const found = namedIn(game, seat, zone, defId);
  expect(found, `${defId} in ${seat} ${zone}`).toHaveLength(1);
  return found[0]!;
}
