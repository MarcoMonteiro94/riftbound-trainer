/**
 * The single entry point that changes a match.
 *
 * `applyIntent` parses the intent with Zod, runs the checks shared by every
 * intent (game over, `expectedSeq`), then hands an Immer draft to the intent's
 * reducer, runs the Outstanding Tasks it queued and the chain's Finalize
 * step (`settleChain`), awards Priority and increments
 * `seq`. Any rejection throws inside `produce`, which
 * discards the draft, so a rejected intent leaves the state and rng exactly as
 * they were.
 */

import { produce } from "immer";
import { settleChain, type EngineRules } from "./chain";
import { assertConservation } from "./conservation";
import { isIllegalIntentError, rejecter, type IllegalIntentError, type Reject } from "./errors";
import { intentSchema, type Intent, type IntentInput, type IntentType } from "./intents";
import { REDUCERS, type Reducer } from "./reducers";
import { DEFAULT_RULES } from "./rules";
import type { CardDefinitionMap, GameEvent, GameState } from "./types";

export interface ApplyResult {
  /** The intent as parsed by the schema: the canonical form to record. */
  readonly intent: Intent;
  readonly state: GameState;
  readonly events: GameEvent[];
}

export type CheckResult = { ok: true } | { ok: false; error: IllegalIntentError };

/**
 * Apply one intent. Returns a new deeply frozen state (the input is never
 * mutated) with `seq` advanced by one, plus its events. Throws
 * `IllegalIntentError` on rejection. `rules` defaults to `DEFAULT_RULES`.
 */
export function applyIntent(
  state: GameState,
  input: IntentInput,
  defs: CardDefinitionMap,
  rules: EngineRules = DEFAULT_RULES,
): ApplyResult {
  const result = runIntent(state, input, defs, rules);
  if (process.env.NODE_ENV !== "production") assertConservation(result.state);
  return result;
}

/**
 * Dry run: would `applyIntent` accept the intent? Returns the rejection with
 * the same code instead of throwing. Engine bugs still throw.
 */
export function checkIntent(
  state: GameState,
  input: IntentInput,
  defs: CardDefinitionMap,
  rules: EngineRules = DEFAULT_RULES,
): CheckResult {
  let result: ApplyResult;
  try {
    result = runIntent(state, input, defs, rules);
  } catch (error) {
    if (isIllegalIntentError(error)) return { ok: false, error };
    throw error;
  }
  // Same dev-only invariant check as applyIntent: an engine bug must not pass as legal.
  if (process.env.NODE_ENV !== "production") assertConservation(result.state);
  return { ok: true };
}

/** Checks every intent goes through, on the untouched state, in order. */
function checkPreconditions(state: GameState, intent: Intent, reject: Reject): void {
  if (state.status.kind === "finished") reject("game_over", "The game is over");
  if (intent.expectedSeq !== undefined && intent.expectedSeq !== state.seq) {
    reject("stale_seq", `Expected seq ${intent.expectedSeq}, but the game is at ${state.seq}`);
  }
  // 333–335: a pending decision is part of a Task; nothing else happens until
  // it is answered. A player may still concede at any time (650).
  const decision = state.pendingDecision;
  if (decision !== null && intent.type !== "decide" && intent.type !== "concede") {
    reject("decision_pending", `Waiting for ${decision.seat} to decide ${decision.kind}`);
  }
}

function runIntent(
  state: GameState,
  input: IntentInput,
  defs: CardDefinitionMap,
  rules: EngineRules,
): ApplyResult {
  const reject = rejecter(input);
  const parsed = intentSchema.safeParse(input);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    return reject("invalid_intent", `Invalid intent: ${detail}`);
  }
  const intent = parsed.data;
  checkPreconditions(state, intent, reject);

  const reducer = REDUCERS[intent.type] as Reducer<IntentType>;
  let events: GameEvent[] = [];
  const next = produce(state, (draft) => {
    events = reducer(draft, intent, { defs, rules, reject });
    // 333–336: Outstanding Tasks run first, then the triggers go on the chain,
    // FEPR finalizes Pending items and Priority goes to whoever the rules name.
    events.push(...settleChain(draft, { defs, rules, prior: { events, before: state } }));
    draft.seq += 1;
  });
  return { intent, state: next, events };
}
