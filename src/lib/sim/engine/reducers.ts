/**
 * Reducers: one per intent type. A reducer receives an Immer draft, validates
 * with `reject` before mutating, and returns the events it produced.
 */

import type { Draft } from "immer";
import type { Reject } from "./errors";
import type { IntentOf, IntentType } from "./intents";
import { opponentOf, type CardDefinitionMap, type GameEvent, type GameState } from "./types";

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

export const REDUCERS: { readonly [T in IntentType]: Reducer<T> } = {
  concede,
};
