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

import { Immer, produce, type Draft } from "immer";
import { settleChain, type EngineRules } from "./chain";
import { assertConservation } from "./conservation";
import { eventSubject, syncPrintedReplacements } from "./dsl/replacements";
import { visibleCards } from "./projection";
import { markReadOnly } from "./readable";
import { numberedNames } from "./labels";
import type { EventGroupEntry, ReplaceableEvent } from "./replacement";
import {
  askDecision,
  paidCostOf,
  soleDecisionAnswer,
  type DecisionRequest,
} from "./decision-kinds";
import {
  InternalEngineError,
  isIllegalIntentError,
  rejecter,
  type IllegalIntentError,
  type Reject,
} from "./errors";
import {
  intentSchema,
  type Intent,
  type IntentInput,
  type IntentType,
  type PayWithEntry,
} from "./intents";
import { decide, REDUCERS, type Reducer } from "./reducers";
import { DEFAULT_RULES } from "./rules";
import { canPayAppliedCost, payAppliedCost } from "./costs";
import type { CostExpr } from "./dsl/cost";
import { poolPayment, withoutPoolParts, type ResolutionPayment } from "./dsl/steps/resources";
import { playTiming } from "./play";
import { activatePayWith } from "./rune-abilities";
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
 * Options of `applyIntent`, `checkIntent` and `legalIntents` (#126). The
 * default is the strict path: what comes from outside the engine (UI, network,
 * a JSON log) must take it.
 */
export interface ApplyOptions {
  /**
   * Fast path for intents the engine built itself (the ones `legalIntents`
   * returns, bot rollouts): the intent is not parsed with Zod (it is taken as
   * canonical, and returned as is), `assertConservation` does not run on the
   * result, and the result is not frozen deeply. Every rule check still runs: a
   * trusted illegal intent is rejected like any other. In `checkIntent` (the
   * dry run of `legalIntents`) the state is not settled either: nothing after
   * the reducer rejects an intent, so the verdict is the same. Never set it
   * for an intent that came from outside.
   */
  readonly trusted?: boolean;
}

/** `produce` without auto-freezing, for the trusted path: its states are not frozen deeply. */
const produceUnfrozen = new Immer({ autoFreeze: false }).produce;

/**
 * How `runIntent` goes: `strict` is the default (Zod parse, frozen result,
 * settled); `trusted` skips the parse and the freeze; `dry` is `trusted` for
 * a verdict only (see `ApplyOptions`).
 */
type Mode = "strict" | "trusted" | "dry";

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
  options: ApplyOptions = {},
): ApplyResult {
  const trusted = options.trusted === true;
  const result = runIntent(state, input, defs, rules, trusted ? "trusted" : "strict", false);
  if (!trusted && process.env.NODE_ENV !== "production") assertConservation(result.state);
  // O caminho trusted não congela em profundidade, mas a transição devolve um
  // estado novo que o engine nunca mais muda: marca para o cache de efeitos.
  if (trusted) markReadOnly(result.state);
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
  options: ApplyOptions = {},
): CheckResult {
  return checkWithMode(state, input, defs, rules, options.trusted === true ? "dry" : "strict");
}

/**
 * Internal confirmation of an intent `legalIntents` built itself (#471): the
 * candidate already has the canonical shape, so it takes the dry fast path
 * (no Zod parse, no settle and no freeze of the discarded state). The verdict
 * is the same as the strict path and `legalIntents` checks conservation once
 * on the starting state in dev. Used only by `legalIntents`; never for an
 * intent that came from outside the engine.
 */
export function checkCanonicalIntent(
  state: GameState,
  input: IntentInput,
  defs: CardDefinitionMap,
  rules: EngineRules = DEFAULT_RULES,
): CheckResult {
  // The verdict is the one of the strict path: nothing after the reducer can
  // reject an intent, and the conservation invariant is checked once on the
  // starting state by `legalIntents` (dev only).
  return checkWithMode(state, input, defs, rules, "canonical");
}

function checkWithMode(
  state: GameState,
  input: IntentInput,
  defs: CardDefinitionMap,
  rules: EngineRules,
  mode: "strict" | "canonical" | "dry",
): CheckResult {
  const trusted = mode !== "strict";
  let result: ApplyResult;
  try {
    result = runIntent(state, input, defs, rules, mode === "canonical" ? "dry" : mode, true);
  } catch (error) {
    if (isIllegalIntentError(error)) return { ok: false, error };
    throw error;
  }
  // Same dev-only invariant check as applyIntent: an engine bug must not pass as legal.
  // The trusted path leaves it to its caller (`legalIntents` runs it once, on the state).
  if (!trusted && process.env.NODE_ENV !== "production") assertConservation(result.state);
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
  mode: Mode,
  checking: boolean,
): ApplyResult {
  const reject = rejecter(input);
  if (mode !== "strict") {
    const intent = input as Intent;
    checkPreconditions(state, intent, reject);
    // A `decide` may resume a suspended effect: it settles even in a dry run.
    const settle = mode === "trusted" || intent.type === "decide";
    return performIntent(
      state,
      intent,
      defs,
      rules,
      reject,
      produceUnfrozen,
      settle,
      mode === "dry",
    );
  }
  const parsed = intentSchema.safeParse(input);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    return reject("invalid_intent", `Invalid intent: ${detail}`);
  }
  const intent = parsed.data;
  checkPreconditions(state, intent, reject);

  if (checking) {
    return performIntent(state, intent, defs, rules, reject, produceUnfrozen, true);
  }
  return performIntent(state, intent, defs, rules, reject, produce, true);
}

const REPLACEMENT_CHOICE = "replacementChoice";

interface SavedReplacementChoice {
  readonly intent: Intent;
  readonly decision: PendingDecision | null;
  readonly originalSeq: number;
  readonly nextInstance: number;
  /**
   * The answers made so far in order: `true`/`false` for a "may" (371), the
   * chosen index for an order (372) and the answer of a decision a
   * replacement's instructions asked (Void Hatchling's "may recycle").
   */
  readonly answers: readonly ReplacementAnswer[];
}

type ReplacementAnswer = DecisionValue;

/** Stop the entire transaction before an optional replacement changes the event. */
class AwaitReplacementChoice {
  constructor(
    readonly seat: Seat,
    readonly sourceId: CardInstanceId | null,
    /** 372: the card name of each effect to put in order (null: not visible); absent for a "may". */
    readonly order?: readonly (string | null)[],
    /** A decision a replacement's instructions asked, to be answered and replayed. */
    readonly request?: DecisionRequest,
    /** What a "yes" pays (430.3), computed where the replacement applies. */
    readonly payment?: ResolutionPayment,
    /** #1414: the card the event hits, visible to the deciding seat, named/numbered. */
    readonly target?: { readonly id: CardInstanceId; readonly name: string },
    /** #1414: the replacement avoids the target's death ("save"). */
    readonly saves?: boolean,
    /** #1414: the source card's name where it happens (a card entering the board is new there). */
    readonly sourceName?: string | null,
    /** #1414: the self replacement makes the card enter ready. */
    readonly enterReady?: boolean,
  ) {}
}

/** #1414: the card a replaced event hits, when `seat` sees it, named in its together-group. */
function replacementTarget(
  state: GameState,
  seat: Seat,
  event: ReplaceableEvent,
  group: readonly EventGroupEntry[] | undefined,
  defs: CardDefinitionMap,
): { readonly id: CardInstanceId; readonly name: string } | undefined {
  const id = eventSubject(event);
  if (id === undefined) return undefined;
  if (!visibleCards(state, seat).has(id)) return undefined;
  const card = state.cards[id];
  if (card === undefined) return undefined;
  const name = defs[card.defId]?.name;
  if (name === undefined) return undefined;
  if (group === undefined) return { id, name };
  // #1414: number repeated names only among the units of the same controller.
  const sameController = group.filter((entry) => entry.controller === card.controller);
  const index = sameController.findIndex((entry) => entry.id === id);
  if (index < 0) return { id, name };
  return {
    id,
    name: numberedNames(sameController.map((entry) => entry.name))[index] ?? name,
  };
}

/** The answer of a pending replacement decision, read by the kind it asked. */
function replacementAnswer(
  pending: PendingDecision,
  answer: unknown,
): ReplacementAnswer | undefined {
  if (answer === undefined) return undefined;
  if (pending.kind === "chooseMode" && pending.params.replacementOrder === true) {
    const chosen = Array.isArray(answer) && answer.length === 1 ? answer[0] : undefined;
    const index = typeof chosen === "string" ? Number(chosen) : Number.NaN;
    return Number.isInteger(index) ? index : undefined;
  }
  if (pending.kind === "yesNo") return typeof answer === "boolean" ? answer : undefined;
  return answer as DecisionValue;
}

/** A deterministic answer for a step decision during a discarded preview run. */
function previewStepAnswer(request: DecisionRequest): DecisionValue {
  switch (request.kind) {
    case "yesNo":
      return false;
    case "chooseObjects":
      return [...request.options.slice(0, Math.min(request.min, request.options.length))];
    case "chooseMode": {
      const count = request.min ?? request.pick;
      return [...request.modes.slice(0, Math.min(count, request.modes.length))];
    }
    case "orderItems":
      return [...request.items];
    case "chooseNumber":
      return request.min;
    case "distribute": {
      const split: Record<string, number> = {};
      for (const target of request.targets) split[target] = request.minEach;
      const first = request.targets[0];
      if (first !== undefined) {
        split[first] = request.total - request.minEach * (request.targets.length - 1);
      }
      return split;
    }
    case "chooseLocation":
      return request.options[0] ?? "";
    case "chooseCostComponent":
      return "Energy";
    case "choosePlayer":
      return request.options[0] ?? "p1";
    case "chooseTopOrBottom":
      return "Top";
    case "chooseOption":
      return request.options[0] ?? "";
    case "chooseName":
      return request.options?.[0] ?? "";
  }
}

function performIntent(
  state: GameState,
  intent: Intent,
  defs: CardDefinitionMap,
  rules: EngineRules,
  reject: Reject,
  produce: typeof produceUnfrozen,
  settle: boolean,
  dry = false,
): ApplyResult {
  let initial = state;
  let original = intent;
  let answers: readonly ReplacementAnswer[] = [];
  let decided: GameEvent[] = [];
  const pending = state.pendingDecision;
  if (intent.type === "decide" && pending?.resume.continuation === REPLACEMENT_CHOICE) {
    const saved = pending.resume.frame as unknown as SavedReplacementChoice;
    const answer = saved ? replacementAnswer(pending, intent.answer) : undefined;
    if (answer === undefined) {
      return reject(
        "invalid_intent",
        pending.kind === "chooseMode"
          ? "Choose which replacement effect applies first"
          : "Not a legal answer to the replacement decision",
      );
    }
    // Validate with the normal decision reducer. The continuation itself is replayed below.
    // The Add abilities of a paid "yes" are activated there, where the cost is paid.
    const payWith = intent.payWith ?? [];
    if (payWith.length > 0 && (answer !== true || paidCostOf(pending) === null)) {
      reject(
        "invalid_intent",
        "Add abilities are activated here only to pay the cost of a yes (430.3)",
      );
    }
    const { payWith: _payWith, ...unpaid } = intent;
    void _payWith;
    produce(state, (draft) => {
      decided = decide(draft, unpaid, { defs, rules: replacementDecisionRules(rules), reject });
    });
    original = saved.intent;
    answers = [...saved.answers, payWith.length > 0 ? { payWith } : answer];
    initial = {
      ...state,
      pendingDecision: saved.decision,
      seq: saved.originalSeq,
      nextInstance: saved.nextInstance,
    };
  }
  /** How `seat` can pay a replacement's optional cost in `at`, runes included; null: it can't. */
  const appliedPayment = (
    at: GameState,
    seat: Seat,
    cost: CostExpr,
    source: CardInstanceId | null,
  ): ResolutionPayment | null => {
    const context = { defs, rules, events: [], source };
    if (!canPayAppliedCost(at, seat, withoutPoolParts(cost), context)) return null;
    const defId = source === null ? undefined : at.cards[source]?.defId;
    const domains = (defId === undefined ? undefined : defs[defId]?.domains) ?? [];
    return poolPayment(at, cost, seat, domains, defs, rules);
  };
  let index = 0;
  let previewing = false;
  // The Add abilities of the "yes" just read, for the `pay` that follows it.
  let payingWith: readonly PayWithEntry[] = [];
  let events: GameEvent[] = [];
  const runtimeRules: EngineRules = {
    ...rules,
    ...(dry ? { dryCheck: true } : {}),
    replacementRuntime: {
      defs,
      choose(seat, sourceId, cost, at, event, group, selfEntryReady) {
        const answer = answers[index];
        if (answer === undefined) {
          if (previewing) return false;
          const payment =
            cost === undefined || at === undefined
              ? null
              : appliedPayment(at, seat, cost, sourceId);
          const sourceName =
            sourceId === null || at === undefined
              ? null
              : visibleCards(at, seat).has(sourceId)
                ? (defs[at.cards[sourceId]?.defId ?? ""]?.name ?? null)
                : null;
          throw new AwaitReplacementChoice(
            seat,
            sourceId,
            undefined,
            undefined,
            payment ?? undefined,
            event === undefined || at === undefined
              ? undefined
              : replacementTarget(at, seat, event, group, defs),
            event?.kind === "kill" ? true : undefined,
            sourceName,
            selfEntryReady === true ? true : undefined,
          );
        }
        const paid = typeof answer === "object" && answer !== null && "payWith" in answer;
        if (typeof answer !== "boolean" && !paid) {
          throw new InternalEngineError("A replacement choice was replayed with the wrong answer");
        }
        index += 1;
        payingWith = paid ? (answer as unknown as { payWith: PayWithEntry[] }).payWith : [];
        return answer !== false;
      },
      chooseOrder(seat, sources, at) {
        const answer = answers[index];
        if (answer === undefined) {
          if (previewing) return 0;
          // Named now, from the state the event happens in: a card that is being
          // played has a new id there that the state before the intent lacks.
          const visible = visibleCards(at, seat);
          const names = sources.map((id) =>
            id !== null && visible.has(id) ? (defs[at.cards[id]!.defId]?.name ?? null) : null,
          );
          throw new AwaitReplacementChoice(seat, null, names);
        }
        if (typeof answer !== "number") {
          throw new InternalEngineError("A replacement order was replayed with the wrong answer");
        }
        index += 1;
        return answer;
      },
      canPay(seat, cost, sourceId, at) {
        return appliedPayment(at, seat, cost, sourceId) !== null;
      },
      pay(draft, seat, cost, sourceId, produced) {
        // 430.3: the runes and other Adds first, then the cost from the Rune Pool.
        const payWith = payingWith;
        payingWith = [];
        if (payWith.length > 0) {
          const timing = playTiming(draft as GameState, seat);
          const added = activatePayWith(draft, seat, payWith, timing, {
            defs,
            rules: runtimeRules,
            reject: rejecter(original),
          });
          produced?.push(...added);
        }
        const context = { defs, rules, events, source: sourceId };
        if (payAppliedCost(draft, seat, cost, context)) return true;
        return rejecter(original)(
          "cannot_pay_cost",
          "Not enough Energy or Power in the Rune Pool for this cost",
        );
      },
      stepDecision(seat, request, draft) {
        const answer = answers[index];
        if (answer !== undefined) {
          index += 1;
          return answer;
        }
        if (previewing) return previewStepAnswer(request);
        const sole = soleDecisionAnswer(draft, seat, request, { defs, rules, events });
        if (sole !== undefined) return sole;
        throw new AwaitReplacementChoice(seat, null, undefined, request);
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
  try {
    const next = produce(initial, (draft) => {
      const reducer = REDUCERS[original.type] as Reducer<IntentType>;
      // Any rejection belongs to the intent being replayed.
      events = reducer(draft, original, { defs, rules: runtimeRules, reject: rejecter(original) });
      if (settle) {
        events.push(
          ...settleChain(draft, { defs, rules: runtimeRules, prior: { events, before: initial } }),
        );
        // No caminho `dry` o estado é descartado depois do veredito: sincronizar
        // os replacements impressos não muda mais nenhuma checagem (#1313).
        if (!dry) syncPrintedReplacements(draft, defs, runtimeRules.effectProviders);
      }
      draft.seq = state.seq + 1;
    });
    // `cardResolved` is engine-internal: the trigger event is consumed inside
    // settleChain and never leaves the engine's public event stream.
    return {
      intent,
      state: next,
      events: [...decided, ...events].filter((event) => event.kind !== "cardResolved"),
    };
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
      const visible = visibleCards(initial, error.seat);
      const nameOf = (id: CardInstanceId | null): string | null =>
        id !== null && visible.has(id) ? (defs[initial.cards[id]!.defId]?.name ?? null) : null;
      askDecision(
        draft,
        error.seat,
        error.request ??
          (error.order
            ? {
                kind: "chooseMode",
                modes: error.order.map((_, i) => String(i)),
                pick: 1,
                replacementOrder: { sources: error.order },
              }
            : {
                kind: "yesNo",
                yesViable: true,
                replacement: {
                  source:
                    error.sourceName === undefined ? nameOf(error.sourceId) : error.sourceName,
                  ...(error.target === undefined ? {} : { target: error.target }),
                  ...(error.saves === true ? { save: true as const } : {}),
                  ...(error.target !== undefined &&
                  error.sourceId !== null &&
                  error.target.id === error.sourceId
                    ? { self: true as const }
                    : {}),
                  ...(error.enterReady === true ? { enterReady: true as const } : {}),
                },
                ...(error.payment?.pays && {
                  pays: error.payment.pays,
                  payWith: error.payment.payWith,
                }),
              }),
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
