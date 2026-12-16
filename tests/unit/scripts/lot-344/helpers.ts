export * from "../lot-341/helpers";

import type { CardDefinition, CardInstanceId, GameState, Seat } from "@/lib/sim/engine";
import { attack, namedIn, type Game } from "../lot-341/helpers";

type PendingDecision = NonNullable<GameState["pendingDecision"]>;

/** A placeholder unit with an explicit Might, for combat scenarios. */
export const dummy = (
  id: string,
  might: number,
  domains: CardDefinition["domains"] = ["body"],
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains,
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
});

/** A Hidden unit with no text, to play a card from face down. */
export const HIDDEN_DUMMY: CardDefinition = {
  id: "hidden-dummy",
  name: "Hidden Dummy",
  type: "unit",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  might: 1,
  tags: [],
  keywords: [{ id: "hidden" }],
};

/** A gear in play that lets its controller play cards of `type` from the trash (366.1). */
export const trashGate = (type?: "unit" | "spell"): CardDefinition => ({
  id: type === undefined ? "trash-gate" : `trash-gate-${type}`,
  name: type === undefined ? "Trash Gate" : `Trash Gate ${type}`,
  type: "gear",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  abilities: [
    {
      id: "fromTrash",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "permission",
            fromZone: "trash",
            ...(type === undefined ? {} : { types: [type] }),
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
});

type AssignOption = {
  total: number;
  targets: { id: CardInstanceId; lethalRemaining: number | null }[];
};

export interface PlayOutHandlers {
  readonly yesNo?: (decision: PendingDecision) => boolean;
  readonly pick?: (
    options: readonly CardInstanceId[],
    decision: PendingDecision,
  ) => readonly CardInstanceId[];
}

function answerOne(game: Game, decision: PendingDecision, handlers: PlayOutHandlers): void {
  if (decision.kind === "assignCombatDamage") {
    const [option] = decision.options as unknown as AssignOption[];
    game.decide(
      Object.fromEntries(
        option!.targets.map((target) => [target.id, target.lethalRemaining ?? option!.total]),
      ),
    );
    return;
  }
  if (decision.kind === "yesNo") {
    const options = decision.options as readonly boolean[];
    game.decide(handlers.yesNo ? handlers.yesNo(decision) : options.includes(true) ? true : false);
    return;
  }
  if (decision.kind === "chooseObjects") {
    const options = decision.options as readonly CardInstanceId[];
    game.decide([...(handlers.pick ? handlers.pick(options, decision) : [options[0]!])]);
    return;
  }
  if (decision.kind === "orderItems") {
    const items = (decision.params.items ?? decision.options) as string[];
    game.decide([...items]);
    return;
  }
  if (decision.kind === "chooseLocation") {
    game.decide((decision.options as string[])[0]!);
    return;
  }
  if (decision.kind === "chooseOption" || decision.kind === "chooseTopOrBottom") {
    game.decide((decision.options as string[])[0]!);
    return;
  }
  if (decision.kind === "chooseNumber") {
    game.decide(Number(decision.params.min ?? 0));
    return;
  }
  throw new Error(`Unexpected decision ${decision.kind}`);
}

/** Answers combat damage and other decisions until the chain and turn walk settle. */
export function playOut(game: Game, handlers: PlayOutHandlers = {}): void {
  for (let guard = 0; guard < 120; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      answerOne(game, decision, handlers);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The game did not settle");
}

/** Attacks with `attackerIds`, passes Focus and answers every decision until the combat ends. */
export function runCombat(
  game: Game,
  attackerIds: readonly CardInstanceId[],
  index = 0,
  handlers: PlayOutHandlers = {},
): void {
  attack(game, attackerIds, index);
  for (let guard = 0; guard < 160; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      answerOne(game, decision, handlers);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    const focus = game.state.showdown?.focus ?? null;
    if (focus !== null) {
      game.apply({ type: "passFocus", seat: focus });
      continue;
    }
    return;
  }
  throw new Error("The combat did not settle");
}

/** p1 attacks with `attackerIds` and both players pass Focus so the Combat starts. */
export function startCombat(game: Game, attackerIds: readonly CardInstanceId[], index = 0) {
  attack(game, attackerIds, index);
  game.apply({ type: "passFocus", seat: "p1" });
  game.apply({ type: "passFocus", seat: "p2" });
}

/** Hides `cardId` at battlefield `index` (controlled by `seat`), then moves to the next turn. */
export function hideCard(game: Game, seat: Seat, cardId: CardInstanceId, index = 0) {
  const field = game.state.battlefields[index]!.card;
  game.edit((draft) => {
    draft.battlefields[index]!.controller = seat;
    draft.cards[field]!.controller = seat;
    draft.runePools[seat].universal = 1;
  });
  game.apply({ type: "hide", seat, cardId, battlefieldId: field });
  game.edit((draft) => {
    draft.turn.number += 1;
  });
  return game.state.battlefields[index]!.facedown!;
}

export const goldTokens = (game: Game, seat: Seat) => namedIn(game, seat, "base", "token:Gold");
