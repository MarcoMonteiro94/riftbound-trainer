/**
 * Deterministic replay: a match is fully described by its config (seed and
 * decks) and its intent log. Replaying runs `createGame` and then
 * `applyIntent` on each intent in order, so the same config and log always
 * reach the same state (compare them with `hashState`). The base for undo and
 * redo (Phase 5) and for the online match log (Phase 7).
 */

import { applyIntent } from "./apply-intent";
import type { EngineRules } from "./chain";
import { DEFAULT_RULES } from "./rules";
import type { GameConfigInput } from "./config";
import { createGame } from "./create-game";
import type { IntentInput } from "./intents";
import type { CardDefinitionMap, GameEvent, GameState } from "./types";

export interface ReplayResult {
  /** The state after the last intent. */
  readonly state: GameState;
  /** The events of every intent, in order. */
  readonly events: GameEvent[];
}

/**
 * Rebuild a match from its config and intent log. Throws what `createGame`
 * throws for a bad config, and the `IllegalIntentError` of the first intent
 * `applyIntent` rejects.
 */
export function replay(
  config: GameConfigInput,
  intents: readonly IntentInput[],
  defs: CardDefinitionMap,
  rules: EngineRules = DEFAULT_RULES,
): ReplayResult {
  let state = createGame(config, defs, rules);
  const events: GameEvent[] = [];
  for (const intent of intents) {
    const result = applyIntent(state, intent, defs, rules);
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}
