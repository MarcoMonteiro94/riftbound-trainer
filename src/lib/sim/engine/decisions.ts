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
 * Kinds travel in `EngineRules.decisionKinds`, like chain item types, never
 * in module state. The built-in ones (`DECISION_KINDS`, `rules.ts`) are
 * `chooseBattlefield` (323.11, 323.12, 463.1), the Combat Damage
 * assignment (467.2.c) and the kinds the card-script DSL asks for
 * (`decision-kinds.ts`: yesNo, chooseObjects, chooseMode, orderItems,
 * chooseNumber, distribute); others come through `engineRules`.
 */

import type { Draft } from "immer";
import { z } from "zod";
import { locateCard, markSeen } from "./zones";
import type { EngineRules } from "./chain";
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
  /** The rules of this call: the decision kinds and battlefield choices among them. */
  readonly rules: EngineRules;
  /**
   * How many events at the start of `events` were already recorded into the
   * turn counters (settleChain records each step in batches). Absent: all of
   * them are new in this call.
   */
  readonly recordedEvents?: number;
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
   * The answer when only one is legal, or undefined when the player has a real
   * choice; then no decision is created. Defaults to "exactly one option: that
   * option", for kinds whose answer is one of the options. A kind whose
   * options describe the choice instead of listing answers (a damage split)
   * overrides it.
   */
  readonly soleAnswer?: (
    state: GameState,
    options: readonly DecisionOption[],
    decision: PendingDecision,
  ) => A | undefined;
  /**
   * Checks the options and `params` of a new decision of this kind; a
   * malformed request (no legal answer, a missing parameter) is an engine bug
   * and throws `InternalEngineError`.
   */
  readonly validate?: (decision: PendingDecision) => void;
  /**
   * Answers `legalIntents` offers. Defaults to the options themselves; a kind
   * whose options describe the choice (a damage split) offers a sample of its
   * legal answers instead.
   */
  readonly candidates?: (
    state: GameState,
    decision: PendingDecision,
    defs?: CardDefinitionMap,
  ) => readonly A[];
  /**
   * Every answer of `candidates` is legal by construction (#599), and answering
   * is never refused after `isLegal`: `legalIntents` offers them without a dry
   * run of each one, which for a Combat Damage split would deal the damage and
   * settle the whole Combat once per candidate.
   */
  readonly candidatesAreLegal?: true;
  /** Whether the kind accepts an empty list of options (a free-form name). */
  readonly allowEmptyOptions?: true;
}

/** The kind named `name` in `rules`; an unknown one is an engine bug. */
export function decisionKind(name: string, rules: EngineRules): DecisionKind {
  const kind = Object.hasOwn(rules.decisionKinds, name) ? rules.decisionKinds[name] : undefined;
  if (!kind) throw new InternalEngineError(`No decision kind ${name}`);
  return kind;
}

/**
 * Ask `seat` to choose among `options` for a decision of kind `kind`.
 * `resume` is serializable data the kind's `resume` continues from; `params`
 * are the kind's public parameters (`min`, `max`…), seen by both seats. With one
 * legal answer (`soleAnswer`) the kind's `resume` runs at once and null is returned; otherwise the
 * decision becomes `GameState.pendingDecision` and is returned, and the
 * caller must stop: the rest of its Task runs through `resume`. A Chain Item
 * may ask while it resolves: it stays on the chain, resolving, until the
 * effect ends (`settleChain`). Asking while another decision is pending, with
 * no option, a repeated option or an unknown kind is an engine bug.
 */
export function requestDecision(
  draft: Draft<GameState>,
  seat: Seat,
  kind: string,
  options: readonly DecisionOption[],
  ctx: DecisionContext,
  resume: DecisionData = {},
  params: DecisionData = {},
): PendingDecision | null {
  const handler = decisionKind(kind, ctx.rules);
  if (draft.pendingDecision !== null) {
    throw new InternalEngineError(
      `Cannot ask for ${kind}: decision ${draft.pendingDecision.id} is still pending`,
    );
  }
  if (options.length === 0 && handler.allowEmptyOptions !== true) {
    throw new InternalEngineError(`Decision ${kind} for ${seat} has no option`);
  }
  const keys = new Set(options.map((option) => JSON.stringify(option)));
  if (keys.size !== options.length) {
    throw new InternalEngineError(`Decision ${kind} for ${seat} repeats an option`);
  }
  const id = decisionId(`dc${draft.nextInstance}`);
  draft.nextInstance += 1;
  const decision: PendingDecision = { id, seat, kind, options: [...options], params, resume };
  handler.validate?.(decision);
  // Choosing among the top of one's own deck grants sight of those cards (look,
  // predict). Only the decider's own decks: an option in an opponent's hand or
  // Facedown Zone, or an opponent's deck not looked at, is never revealed by
  // being offered. Recorded before auto-answering so either path keeps it.
  if (kind === "chooseObjects") {
    markSeen(
      draft,
      options.filter((option): option is CardInstanceId => {
        if (typeof option !== "string" || !Object.hasOwn(draft.cards, option)) return false;
        const location = locateCard(draft as GameState, option as CardInstanceId);
        return (
          location !== null &&
          (location.zone === "mainDeck" || location.zone === "runeDeck") &&
          location.seat === seat
        );
      }),
      seat,
    );
  }

  // No useless click: with one legal answer the engine answers on its own.
  const sole = handler.soleAnswer
    ? handler.soleAnswer(draft as GameState, options, decision)
    : options.length === 1
      ? options[0]
      : undefined;
  if (sole !== undefined) {
    const parsed = handler.answerSchema.safeParse(sole);
    if (!parsed.success || !handler.isLegal(draft as GameState, decision, parsed.data)) {
      throw new InternalEngineError(`The sole answer to ${kind} is not a legal answer`);
    }
    handler.resume(draft, parsed.data, { ...ctx, decision });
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

/**
 * 323.11, 323.12, 463.1: "the Turn Player chooses one of those Battlefields".
 * The options are battlefield ids; `resume.purpose` names the continuation
 * in `EngineRules.battlefieldChoices` (starting a Showdown, a Combat).
 */
export const chooseBattlefield: DecisionKind<CardInstanceId> = Object.freeze<
  DecisionKind<CardInstanceId>
>({
  answerSchema: cardInstanceIdSchema,
  isLegal: (state, decision, answer) =>
    decision.options.includes(answer) && state.battlefields.some((bf) => bf.card === answer),
  resume: (draft, battlefield, ctx) => {
    const purpose = ctx.decision.resume.purpose;
    const choices = ctx.rules.battlefieldChoices;
    const handler =
      typeof purpose === "string" && Object.hasOwn(choices, purpose) ? choices[purpose] : undefined;
    if (!handler) {
      throw new InternalEngineError(`No battlefield choice for ${String(purpose)}`);
    }
    handler(draft, battlefield, ctx);
  },
});
