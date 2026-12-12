/**
 * Reducers: one per intent type. A reducer receives an Immer draft, validates
 * with `reject` before mutating, and returns the events it produced.
 */

import type { Draft } from "immer";
import type { Reject } from "./errors";
import type { IntentOf, IntentType } from "./intents";
import {
  cardInstanceId,
  opponentOf,
  type CardDefinitionMap,
  type GameEvent,
  type GameState,
} from "./types";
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
 * Only the rune's controller may activate it (191.4). When a player may
 * activate (430.3) is left to the turn structure.
 */
export const activateRune: Reducer<"activateRune"> = (draft, intent, { defs, reject }) => {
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

export const REDUCERS: { readonly [T in IntentType]: Reducer<T> } = {
  concede,
  activateRune,
};
