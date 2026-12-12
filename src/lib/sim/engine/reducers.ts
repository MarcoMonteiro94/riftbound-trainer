/**
 * Reducers: one per intent type. A reducer receives an Immer draft, validates
 * with `reject` before mutating, and returns the events it produced.
 */

import type { Draft } from "immer";
import { assertPriority, passPriority as passChainPriority } from "./chain";
import { markCleanup } from "./cleanup";
import { drawCards, recycle } from "./deck";
import type { Reject } from "./errors";
import type { IntentOf, IntentType } from "./intents";
import {
  cardInstanceId,
  opponentOf,
  type CardDefinitionMap,
  type GameEvent,
  type GameState,
} from "./types";
import { endMainPhase, startFirstTurn } from "./turn";
import { locateCard, moveCard } from "./zones";

export interface ReducerContext {
  readonly defs: CardDefinitionMap;
  readonly reject: Reject;
}

export type Reducer<T extends IntentType> = (
  draft: Draft<GameState>,
  intent: IntentOf<T>,
  ctx: ReducerContext,
) => GameEvent[];

/** 650–651.1: the conceding player leaves; in 1v1 the other player wins. */
export const concede: Reducer<"concede"> = (draft, intent) => {
  const winner = opponentOf(intent.seat);
  draft.status = { kind: "finished", winner, reason: "concede" };
  return [{ kind: "gameEnded", winner, reason: "concede" }];
};

/**
 * 164.2: a basic rune's Add abilities. `exhaust` ([E]: Add [1]) needs a ready
 * rune; `recycle` (Recycle this: Add [C]) sends it to the bottom of its
 * owner's Rune Deck (417.1.b), ready or not, and adds Power of its domain.
 * Add abilities resolve at once: no chain item, no priority change (430.2).
 * Only the rune's controller may activate it (191.4). Activating an ability is
 * a Discretionary Action, so it needs Priority (312.1, 316.5.b, 411.1). Add
 * Reactions may also be activated without Priority while a cost is being paid
 * (204.4.b.1, 430.3, 445.2.c); that window comes with the pay-costs step of
 * playing cards, as an internal call, not through this intent. Exhausting changes a status
 * (124.2, 319.7) and recycling takes the rune off the board (319.6), so both
 * mark a Cleanup.
 */
export const activateRune: Reducer<"activateRune"> = (draft, intent, { defs, reject }) => {
  if (draft.status.kind !== "playing") reject("game_not_started", "The game has not started");
  assertPriority(draft as GameState, intent.seat, reject);
  const id = cardInstanceId(intent.runeId);
  const rune = Object.hasOwn(draft.cards, id) ? draft.cards[id] : undefined;
  if (!rune) return reject("card_not_found", `No card ${intent.runeId}`);
  const def = defs[rune.defId];
  if (def?.type !== "rune") return reject("invalid_target", `${intent.runeId} is not a rune`);
  const where = locateCard(draft as GameState, id);
  if (where?.zone !== "base") {
    return reject("invalid_target", `Rune ${intent.runeId} is not on the board`);
  }
  if (rune.controller !== intent.seat) {
    return reject("not_controller", `Rune ${intent.runeId} is controlled by ${rune.controller}`);
  }
  const pool = draft.runePools[intent.seat];

  if (intent.ability === "exhaust") {
    if (rune.exhausted) return reject("card_exhausted", `Rune ${intent.runeId} is exhausted`);
    rune.exhausted = true;
    pool.energy += 1;
    markCleanup(draft, "statusChange"); // 319.7: Exhausted is a status (124.2).
    return [
      {
        kind: "runeActivated",
        seat: intent.seat,
        rune: id,
        ability: "exhaust",
        added: { energy: 1 },
      },
    ];
  }

  const [domain, ...others] = def.domains;
  if (domain === undefined || others.length > 0) {
    return reject("invalid_target", `Rune ${intent.runeId} is not a basic rune of one domain`);
  }
  moveCard(draft, id, { zone: "runeDeck", seat: rune.owner, position: "bottom" });
  pool.power[domain] += 1;
  markCleanup(draft, "boardChange"); // 319.6: the rune left the board.
  return [
    {
      kind: "runeActivated",
      seat: intent.seat,
      rune: id,
      ability: "recycle",
      added: { power: domain, amount: 1 },
    },
  ];
};

/**
 * 117: in turn order, each player sets aside 0–2 cards from hand, draws as
 * many (117.2) and then recycles the set-aside cards (117.3). Drawing first
 * means a set-aside card cannot come straight back. After the second player
 * the match is ready for turn 1 (118).
 */
export const mulligan: Reducer<"mulligan"> = (draft, intent, { defs, reject }) => {
  if (draft.status.kind !== "setup" || draft.turn.phase !== "mulligan") {
    reject("invalid_phase", "Mulligans happen only during setup");
  }
  if (draft.turn.mulliganSeat !== intent.seat) {
    reject("not_your_turn", `It is ${draft.turn.mulliganSeat}'s turn to mulligan`);
  }
  const hand = draft.players[intent.seat].hand;
  for (const id of intent.cardIds) {
    if (!hand.includes(id)) reject("invalid_intent", `Card ${id} is not in ${intent.seat}'s hand`);
  }

  // The set-aside cards stay out of the way: the draw only touches the deck.
  drawCards(draft, intent.seat, intent.cardIds.length);
  recycle(draft, intent.seat, intent.cardIds, defs);

  if (intent.seat === draft.turn.firstPlayer) {
    draft.turn.mulliganSeat = opponentOf(intent.seat);
  } else {
    draft.turn.mulliganSeat = null;
    draft.turn.phase = "ready";
  }
  return [{ kind: "mulligan", seat: intent.seat, count: intent.cardIds.length }];
};

/** 118, 302: the First Player starts turn 1 after both mulligans (117). */
export const startGame: Reducer<"startGame"> = (draft, intent, { defs, reject }) => {
  if (draft.status.kind !== "setup" || draft.turn.phase !== "ready") {
    reject("invalid_phase", "The game starts once, after both mulligans");
  }
  if (intent.seat !== draft.turn.firstPlayer) {
    reject("not_your_turn", `The First Player, ${draft.turn.firstPlayer}, starts the game`);
  }
  const events: GameEvent[] = [];
  startFirstTurn(draft, { defs, events });
  return events;
};

/**
 * 316.9: only the Turn Player ends the turn (410, 411.1), in their Main Phase
 * and in a Neutral Open State (316.5.b): nothing on the chain. Ending the turn
 * is a Discretionary Action, so the Turn Player must hold Priority (312.1).
 */
export const endTurn: Reducer<"endTurn"> = (draft, intent, { defs, reject }) => {
  if (draft.status.kind !== "playing") reject("game_not_started", "The game has not started");
  if (intent.seat !== draft.turn.turnPlayer) {
    reject("not_your_turn", `It is ${draft.turn.turnPlayer}'s turn`);
  }
  if (draft.turn.phase !== "main") {
    reject("invalid_phase", `The turn ends from the Main Phase, not ${draft.turn.phase}`);
  }
  if (draft.chain.items.length > 0 || draft.resolving) {
    reject("chain_not_empty", "The turn ends only in a Neutral Open State (empty chain)");
  }
  assertPriority(draft as GameState, intent.seat, reject);
  const events: GameEvent[] = [];
  endMainPhase(draft, { defs, events });
  return events;
};

/**
 * 338.1.b, 339–340: only the player with Priority passes it. When both have
 * passed in sequence the newest item resolves and the cycle restarts
 * (340.3–340.4); otherwise the other seat gains Priority.
 */
export const passPriority: Reducer<"passPriority"> = (draft, intent, { defs, reject }) => {
  if (draft.status.kind !== "playing") reject("game_not_started", "The game has not started");
  assertPriority(draft as GameState, intent.seat, reject);
  if (draft.chain.items.length === 0) {
    reject("chain_empty", "There is no chain to pass Priority on; end the turn instead");
  }
  const events: GameEvent[] = [];
  passChainPriority(draft, intent.seat, { defs, events });
  return events;
};

export const REDUCERS: { readonly [T in IntentType]: Reducer<T> } = {
  concede,
  activateRune,
  mulligan,
  startGame,
  endTurn,
  passPriority,
};
