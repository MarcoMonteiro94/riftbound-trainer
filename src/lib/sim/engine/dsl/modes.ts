/**
 * Modes (355.3): "Choose one —", a bulleted list of modes of a spell or
 * ability (`chooseMode`). The modes are chosen in step 2 of playing it,
 * before the targets (355.3 precedes 355.5), and kept in the item's frame
 * (`ExecutorFrame.modes`) for the executor, which runs only them.
 *
 * - **Played** (a card, an activated ability): `chooseModes`, a `ChooseHook`
 *   of the finalization pipeline, asks through the pipeline's `choose` (key
 *   `MODES_CHOICE_KEY`), so the play is asked before anything happens and
 *   redone with the answer, like a target.
 * - **Triggered** (a triggered ability, a Reflexive Trigger): they choose as
 *   they are finalized (402, like their targets, 403.2): `finalizeModes`
 *   asks a `chooseMode` decision and the item waits Pending for the answer.
 *
 * One `chooseMode` per effect: the first one outside a Reflexive Trigger or a
 * Delayed Ability (those are other items, with their own choices).
 * "Do X of the following" (388.1.b) is not this: it is `doModes`
 * (`reflexive.ts`), chosen as it is executed.
 */

import type { Draft } from "immer";
import { removeFromChain, type ChainContext, type EngineRules } from "../chain";
import { askDecision, type DecisionContinuation, type DecisionRequest } from "../decision-kinds";
import { InternalEngineError } from "../errors";
import type { ChooseHook, FinalizationEnv } from "../finalize";
import type {
  CardDefinitionMap,
  CardInstanceId,
  ChainItem,
  ChainItemId,
  DecisionValue,
  GameState,
} from "../types";
import type { ExecutorFrame } from "./interpreter";
import type { ChooseModeStep, Step } from "./step";
import {
  effectOfItem,
  executionView,
  frameOfItem,
  modeViable,
  type FinalizeOutcome,
} from "./targets";

/** The key of the mode choice among a play's choices (`FinalizationRequest.answers`). */
export const MODES_CHOICE_KEY = "modes";

/** The continuation of a triggered item's mode decision. */
export const TRIGGER_MODES_CONTINUATION = "triggerModes";

/**
 * The `chooseMode` of `program` whose modes are chosen with it: the first one,
 * not inside a `doThis`, `doModes` or `createDelayed` (they choose their own
 * when they become items). Both branches of an `if` count, as for targets.
 */
export function modeStepOf(program: Step | undefined): ChooseModeStep | undefined {
  const walk = (step: Step): ChooseModeStep | undefined => {
    switch (step.kind) {
      case "chooseMode":
        return step;
      case "sequence":
        for (const child of step.steps) {
          const found = walk(child);
          if (found) return found;
        }
        return undefined;
      case "if":
      case "ifYouDid":
        return walk(step.then) ?? (step.else ? walk(step.else) : undefined);
      case "may":
      case "payToDo":
      case "repeat":
        return walk(step.step);
      default:
        return undefined;
    }
  };
  return program ? walk(program) : undefined;
}

/** The key of a mode already chosen this turn, in `GameState.abilityUses`. */
export function chosenModeKey(
  sourceId: CardInstanceId,
  abilityId: string | undefined,
  mode: number,
): string {
  return `${sourceId}:${abilityId ?? ""}:chosenMode:${mode}`;
}

/** Whether mode `mode` of the ability was already chosen this turn. */
export function modeChosenThisTurn(
  state: GameState,
  sourceId: CardInstanceId,
  abilityId: string | undefined,
  mode: number,
): boolean {
  return Object.hasOwn(state.abilityUses, chosenModeKey(sourceId, abilityId, mode));
}

/**
 * Record that mode `mode` was chosen this turn. Kept in `GameState.abilityUses`,
 * which the turn start empties and the projection filters by its source's visibility.
 */
export function markModeChosen(
  draft: Draft<GameState>,
  sourceId: CardInstanceId,
  abilityId: string | undefined,
  mode: number,
): void {
  draft.abilityUses[chosenModeKey(sourceId, abilityId, mode)] = 1;
}

/** What reads the board to tell whether a mode has legal targets (`modeViable`). */
export interface ModeViability {
  readonly defs: CardDefinitionMap;
  readonly rules: EngineRules | undefined;
}

/**
 * The modes of `step` still available now: not chosen this turn (with
 * `excludeChosenThisTurn`) and viable, with legal targets for every choice
 * they make (355.3, 355.8). Without `viability` the second test is skipped.
 */
function availableModes(
  step: ChooseModeStep,
  item: ChainItem,
  state: GameState,
  viability?: ModeViability,
): string[] {
  const program = viability && effectOfItem(state, item, viability.defs);
  return step.modes
    .map((_, i) => i)
    .filter(
      (mode) =>
        step.excludeChosenThisTurn !== true ||
        item.sourceId === undefined ||
        !modeChosenThisTurn(state, item.sourceId, item.abilityId, mode),
    )
    .filter(
      (mode) =>
        viability === undefined ||
        modeViable(state, item, program, mode, viability.defs, viability.rules),
    )
    .map(String);
}

/** The `chooseMode` decision of `step`: its available modes by index, exactly `count` of them. */
export function modeRequest(
  step: ChooseModeStep,
  item: ChainItem,
  state: GameState,
  viability?: ModeViability,
): Extract<DecisionRequest, { kind: "chooseMode" }> {
  return {
    kind: "chooseMode",
    modes: availableModes(step, item, state, viability),
    pick: step.count,
  };
}

/** The chosen mode indices of an answer, as they are written (355.3). */
function modeIndices(answer: DecisionValue): number[] {
  if (!Array.isArray(answer)) throw new InternalEngineError("chooseMode answers a list");
  return answer.map((mode) => Number(mode)).sort((a, b) => a - b);
}

/** Write the chosen `modes` into the item's frame, creating the frame if needed. */
function recordModes(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  modes: readonly number[],
  step: ChooseModeStep | undefined,
  execution = 1,
): void {
  item.frame ??= frameOfItem(item as ChainItem) as Draft<ExecutorFrame>;
  if (execution === 1) {
    (item.frame as { modes: number[] }).modes = [...modes];
  } else {
    const repeated = (item.frame.repeatModes ?? []).map((chosen) => [...chosen]);
    repeated[execution - 2] = [...modes];
    (item.frame as { repeatModes?: number[][] }).repeatModes = repeated;
  }
  if (step?.excludeChosenThisTurn === true && item.sourceId !== undefined) {
    for (const mode of modes) markModeChosen(draft, item.sourceId, item.abilityId, mode);
  }
}

/** Whether the item still has to choose the modes of `step`. */
function unchosen(item: ChainItem, step: ChooseModeStep | undefined): step is ChooseModeStep {
  return step !== undefined && (item.frame?.modes.length ?? 0) === 0;
}

/**
 * 355.3, step 2 of playing a card or activating an ability: choose its modes.
 * A triggered item chooses when it is finalized instead (`finalizeModes`).
 */
export const chooseModes: ChooseHook = (draft, item, env: FinalizationEnv) => {
  if (item.origin === "triggered") return;
  chooseExecutionModes(draft, item, env, 1);
};

/**
 * The modes of one execution of `item` (820.2.a: each may choose its own).
 * False while the choice is awaited.
 */
export function chooseExecutionModes(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  env: FinalizationEnv,
  execution: number,
): boolean {
  const step = modeStepOf(effectOfItem(draft as GameState, item as ChainItem, env.defs));
  const view = executionView(item as ChainItem, execution);
  if (!unchosen(view, step)) return true;
  if (!env.choose) throw new InternalEngineError("chooseModes needs a chooser");
  // What the other executions chose does not limit this one's targets.
  const own = { ...view, frame: { ...view.frame!, targets: {}, modes: [] } };
  const request = modeRequest(step, own, draft as GameState, {
    defs: env.defs,
    rules: env.rules,
  });
  if (request.modes.length < step.count) {
    env.reject("no_legal_targets", "No legal mode to choose (355.3)");
  }
  const answer = env.choose(
    execution === 1 ? MODES_CHOICE_KEY : `${MODES_CHOICE_KEY}#${execution}`,
    item.frame?.actor ?? item.controller,
    execution === 1 ? request : { ...request, execution },
  );
  // Awaited: the play is redone with the answer.
  if (answer === undefined) return false;
  recordModes(draft, item, modeIndices(answer), step, execution);
  return true;
}

/**
 * 355.3, 402: a triggered item chooses its modes as it is finalized. "waiting"
 * while the decision is pending; nothing to choose, or answered at once (all
 * the modes), goes on to the targets.
 */
export function finalizeModes(
  draft: Draft<GameState>,
  item: Draft<ChainItem>,
  ctx: ChainContext,
): FinalizeOutcome {
  const state = draft as GameState;
  const step = modeStepOf(effectOfItem(state, item as ChainItem, ctx.defs));
  if (!unchosen(item as ChainItem, step)) return;
  const request = modeRequest(step, item as ChainItem, state, {
    defs: ctx.defs,
    rules: ctx.rules,
  });
  if (request.modes.length < step.count) {
    // 403.4: no legal mode to choose, so the item leaves the chain (not a Counter).
    const seat = item.frame?.actor ?? item.controller;
    removeFromChain(draft, item.id, ctx);
    ctx.events.push({ kind: "chainItemRemoved", seat, item: item.id, reason: "noLegalTargets" });
    return "removed";
  }
  const asked = askDecision(
    draft,
    item.frame?.actor ?? item.controller,
    request,
    TRIGGER_MODES_CONTINUATION,
    { item: item.id } as unknown as DecisionValue,
    ctx,
  );
  if (asked !== null) return "waiting";
}

/** Records the answer to a triggered item's mode decision. */
export const resumeTriggerModes: DecisionContinuation = (draft, answer, saved, ctx) => {
  const id = (saved as { item?: ChainItemId }).item;
  const item = draft.chain.items.find((candidate) => candidate.id === id);
  if (!item || item.status !== "pending") {
    throw new InternalEngineError(`No Pending item ${String(id)} to choose modes for`);
  }
  const step = modeStepOf(effectOfItem(draft as GameState, item as ChainItem, ctx.defs));
  recordModes(draft, item, modeIndices(answer), step);
};
