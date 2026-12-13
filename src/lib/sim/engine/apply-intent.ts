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

import { produce, type Draft } from "immer";
import { settleChain, type EngineRules } from "./chain";
import { assertConservation } from "./conservation";
import { syncPrintedReplacements } from "./dsl/replacements";
import { visibleCards } from "./projection";
import { askDecision } from "./decision-kinds";
import {
  InternalEngineError,
  isIllegalIntentError,
  rejecter,
  type IllegalIntentError,
  type Reject,
} from "./errors";
import { intentSchema, type Intent, type IntentInput, type IntentType } from "./intents";
import { decide, REDUCERS, type Reducer } from "./reducers";
import { DEFAULT_RULES } from "./rules";
import {
  decisionId,
  type CardDefinitionMap,
  type CardInstanceId,
  type DecisionValue,
  type GameEvent,
  type GameState,
  type PendingDecision,
  type Seat,
} from "./types";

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

  return performIntent(state, intent, defs, rules, reject);
}

const REPLACEMENT_CHOICE = "replacementChoice";

interface SavedReplacementChoice {
  readonly intent: Intent;
  readonly decision: PendingDecision | null;
  readonly originalSeq: number;
  readonly nextInstance: number;
  readonly answers: readonly boolean[];
}

/** Stop the entire transaction before an optional replacement changes the event. */
class AwaitReplacementChoice {
  constructor(
    readonly seat: Seat,
    readonly sourceId: CardInstanceId | null,
  ) {}
}

function performIntent(
  state: GameState,
  intent: Intent,
  defs: CardDefinitionMap,
  rules: EngineRules,
  reject: Reject,
): ApplyResult {
  let initial = state;
  let original = intent;
  let answers: readonly boolean[] = [];
  let decided: GameEvent[] = [];
  const pending = state.pendingDecision;
  if (intent.type === "decide" && pending?.resume.continuation === REPLACEMENT_CHOICE) {
    const saved = pending.resume.frame as unknown as SavedReplacementChoice;
    if (!saved || typeof intent.answer !== "boolean") {
      return reject("invalid_intent", "Choose Yes or No to apply the replacement effect");
    }
    // Validate with the normal decision reducer. The continuation itself is replayed below.
    produce(state, (draft) => {
      decided = decide(draft, intent, { defs, rules: replacementDecisionRules(rules), reject });
    });
    original = saved.intent;
    answers = [...saved.answers, intent.answer];
    initial = {
      ...state,
      pendingDecision: saved.decision,
      seq: saved.originalSeq,
      nextInstance: saved.nextInstance,
    };
  }
  let index = 0;
  let previewing = false;
  const runtimeRules: EngineRules = {
    ...rules,
    replacementRuntime: {
      defs,
      choose(seat, sourceId) {
        const answer = answers[index];
        if (answer === undefined) {
          if (previewing) return false;
          throw new AwaitReplacementChoice(seat, sourceId);
        }
        index += 1;
        return answer;
      },
      preview(run) {
        const before = index;
        const wasPreviewing = previewing;
        previewing = true;
        try {
          return run();
        } finally {
          index = before;
          previewing = wasPreviewing;
        }
      },
    },
  };

  let events: GameEvent[] = [];
  try {
    const next = produce(initial, (draft) => {
      const reducer = REDUCERS[original.type] as Reducer<IntentType>;
      // Any rejection belongs to the intent being replayed.
      events = reducer(draft, original, { defs, rules: runtimeRules, reject: rejecter(original) });
      events.push(
        ...settleChain(draft, { defs, rules: runtimeRules, prior: { events, before: initial } }),
      );
      syncPrintedReplacements(draft, defs);
      draft.seq = state.seq + 1;
    });
    return { intent, state: next, events: [...decided, ...events] };
  } catch (error) {
    if (!(error instanceof AwaitReplacementChoice)) throw error;
    const events = [...decided];
    const saved: SavedReplacementChoice = {
      intent: original,
      decision: initial.pendingDecision,
      originalSeq: initial.seq,
      nextInstance: initial.nextInstance,
      answers,
    };
    const next = produce(state, (draft) => {
      draft.pendingDecision = null;
      const source =
        error.sourceId !== null && visibleCards(initial, error.seat).has(error.sourceId)
          ? defs[initial.cards[error.sourceId]!.defId]?.name
          : undefined;
      askDecision(
        draft,
        error.seat,
        { kind: "yesNo", yesViable: true, replacement: { source: source ?? null } },
        REPLACEMENT_CHOICE,
        saved as unknown as DecisionValue,
        { defs, rules: replacementDecisionRules(rules), events },
      );
      // Prompt ids are in a separate namespace from the replayed transaction's objects/decisions.
      const id = decisionId(`dc-replacement-${state.seq}`);
      (draft.pendingDecision as Draft<PendingDecision> | null)!.id = id;
      const requested = events.at(-1);
      if (requested?.kind !== "decisionRequested")
        throw new InternalEngineError("Missing replacement decision");
      events[events.length - 1] = { ...requested, id };
      draft.nextInstance = initial.nextInstance;
      draft.seq += 1;
    });
    return { intent, state: next, events };
  }
}

function replacementDecisionRules(rules: EngineRules): EngineRules {
  return {
    ...rules,
    decisionContinuations: {
      ...rules.decisionContinuations,
      [REPLACEMENT_CHOICE]: () => {},
    },
  };
}
