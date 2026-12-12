/**
 * Pending decisions: the engine stops in the middle of a rule to let one
 * player choose (412: whoever performs the action makes its choices).
 *
 * A Task that needs a choice calls `requestDecision`. With two or more legal
 * options, the decision goes to `GameState.pendingDecision`: the Tasks stop
 * there (`runTasks`), nobody has Priority (335) and every intent but `decide`
 * and `concede` is rejected as `decision_pending`. The `decide` intent from
 * the deciding seat checks the answer against the kind's schema and
 * `isLegal`, clears the decision and calls the kind's `resume`, which
 * continues the Task; the queued Tasks then run again. With one legal option
 * the engine answers on its own and no decision appears: the rules do not say
 * a choice of one is skipped, but nothing reacts to the act of choosing, so
 * the result is the same.
 *
 * Kinds live in a registry (`DECISION_KINDS`), like chain item types. The
 * engine registers `chooseBattlefield` (323.11, 323.12, 463.1); card choices,
 * targets and modes (Phase 3) register their own kinds.
 */

import type { Draft } from "immer";
import { z } from "zod";
import { InternalEngineError } from "./errors";
import { cardInstanceIdSchema } from "./intents";
import {
  decisionId,
  type CardDefinitionMap,
  type CardInstanceId,
  type DecisionData,
  type DecisionOption,
  type GameEvent,
  type GameState,
  type PendingDecision,
  type Seat,
} from "./types";

export interface DecisionContext {
  readonly defs: CardDefinitionMap;
  /** Where the continuation pushes the events it produces. */
  readonly events: GameEvent[];
}

export interface ResumeContext extends DecisionContext {
  /** The decision being answered, already cleared from the state. */
  readonly decision: PendingDecision;
}

/** How the engine checks and continues one kind of decision. */
export interface DecisionKind<A = unknown> {
  /** Shape of an answer; anything else is rejected as `invalid_intent`. */
  readonly answerSchema: z.ZodType<A>;
  /** Whether a well-formed answer is legal for this decision now. */
  readonly isLegal: (state: GameState, decision: PendingDecision, answer: A) => boolean;
  /** Continue the Task that asked, with the answer. */
  readonly resume: (draft: Draft<GameState>, answer: A, ctx: ResumeContext) => void;
  /**
   * The answer that picks `option`, used when it is the only one. Defaults to
   * the option itself, for kinds whose answer is one of the options.
   */
  readonly answerFor?: (option: DecisionOption) => A;
}

/** The registered decision kinds. Written only by `registerDecisionKind`. */
const KINDS: Record<string, DecisionKind> = {};

/** The registered decision kinds, by name (read-only view). */
export const DECISION_KINDS: Readonly<Record<string, DecisionKind>> = KINDS;

/**
 * Register a decision kind and return a function that removes it.
 * Registering the same kind again is a no-op (module reloads); a different
 * kind under a registered name is an engine bug.
 */
export function registerDecisionKind<A>(name: string, kind: DecisionKind<A>): () => void {
  const entry = kind as DecisionKind;
  const existing = Object.hasOwn(KINDS, name) ? KINDS[name] : undefined;
  if (existing !== undefined && existing !== entry) {
    throw new InternalEngineError(`Decision kind ${name} is already registered`);
  }
  KINDS[name] = entry;
  return () => {
    if (KINDS[name] === entry) delete KINDS[name];
  };
}

/** The kind registered as `name`; an unknown one is an engine bug. */
export function decisionKind(name: string): DecisionKind {
  const kind = Object.hasOwn(KINDS, name) ? KINDS[name] : undefined;
  if (!kind) throw new InternalEngineError(`No decision kind ${name}`);
  return kind;
}

/**
 * Ask `seat` to choose among `options` for a decision of kind `kind`.
 * `resume` is serializable data the kind's `resume` continues from. With one
 * option the kind's `resume` runs at once and null is returned; otherwise the
 * decision becomes `GameState.pendingDecision` and is returned, and the
 * caller must stop: the rest of its Task runs through `resume`. Asking while
 * another decision is pending, while a Chain Item resolves, with no option or
 * with an unknown kind is an engine bug.
 */
export function requestDecision(
  draft: Draft<GameState>,
  seat: Seat,
  kind: string,
  options: readonly DecisionOption[],
  ctx: DecisionContext,
  resume: DecisionData = {},
): PendingDecision | null {
  const handler = decisionKind(kind);
  if (draft.pendingDecision !== null) {
    throw new InternalEngineError(
      `Cannot ask for ${kind}: decision ${draft.pendingDecision.id} is still pending`,
    );
  }
  if (options.length === 0) {
    throw new InternalEngineError(`Decision ${kind} for ${seat} has no option`);
  }
  if (draft.resolving) {
    // Continuing a resolution after an answer needs its own machinery (Phase 3).
    throw new InternalEngineError(`Cannot ask for ${kind} while a Chain Item resolves`);
  }
  const id = decisionId(`dc${draft.nextInstance}`);
  draft.nextInstance += 1;
  const decision: PendingDecision = { id, seat, kind, options: [...options], resume };

  if (options.length === 1) {
    const only = options[0]!;
    const answer = handler.answerFor ? handler.answerFor(only) : only;
    handler.resume(draft, answer, { ...ctx, decision });
    return null;
  }
  draft.pendingDecision = decision as Draft<PendingDecision>;
  ctx.events.push({ kind: "decisionRequested", id, seat, decision: kind });
  return decision;
}

/* ---------------------------------------------------------------- */
/*  chooseBattlefield (323.11, 323.12, 463.1)                       */
/* ---------------------------------------------------------------- */

/** Continues a Task once the Turn Player has chosen a battlefield. */
export type BattlefieldChoiceHandler = (
  draft: Draft<GameState>,
  battlefield: CardInstanceId,
  ctx: ResumeContext,
) => void;

const BATTLEFIELD_CHOICES: Record<string, BattlefieldChoiceHandler> = {};

/**
 * Register what a `chooseBattlefield` decision with `resume.purpose ===
 * purpose` continues with (starting a Showdown, a Combat), and return a
 * function that removes it.
 */
export function registerBattlefieldChoice(
  purpose: string,
  handler: BattlefieldChoiceHandler,
): () => void {
  const existing = Object.hasOwn(BATTLEFIELD_CHOICES, purpose)
    ? BATTLEFIELD_CHOICES[purpose]
    : undefined;
  if (existing !== undefined && existing !== handler) {
    throw new InternalEngineError(`Battlefield choice ${purpose} is already registered`);
  }
  BATTLEFIELD_CHOICES[purpose] = handler;
  return () => {
    if (BATTLEFIELD_CHOICES[purpose] === handler) delete BATTLEFIELD_CHOICES[purpose];
  };
}

/**
 * 323.11, 323.12, 463.1: "the Turn Player chooses one of those Battlefields".
 * The options are battlefield ids; `resume.purpose` names the registered
 * continuation (`registerBattlefieldChoice`).
 */
export const chooseBattlefield: DecisionKind<CardInstanceId> = {
  answerSchema: cardInstanceIdSchema,
  isLegal: (state, decision, answer) =>
    decision.options.includes(answer) && state.battlefields.some((bf) => bf.card === answer),
  resume: (draft, battlefield, ctx) => {
    const purpose = ctx.decision.resume.purpose;
    const handler =
      typeof purpose === "string" && Object.hasOwn(BATTLEFIELD_CHOICES, purpose)
        ? BATTLEFIELD_CHOICES[purpose]
        : undefined;
    if (!handler) {
      throw new InternalEngineError(`No battlefield choice registered for ${String(purpose)}`);
    }
    handler(draft, battlefield, ctx);
  },
  answerFor: (option) => cardInstanceIdSchema.parse(option),
};

registerDecisionKind("chooseBattlefield", chooseBattlefield);
