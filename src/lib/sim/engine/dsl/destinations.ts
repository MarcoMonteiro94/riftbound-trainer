/**
 * Move Destinations (355.4): every Move with `to: "chosen"` has its destination
 * chosen as the spell or ability is played (355.5.b: a trigger's as it is
 * finalized), and kept in the item's frame (`ExecutorFrame.destinations`, per
 * [Repeat] execution like the targets, 820.2). The `move` step reads it when it
 * resolves (`steps/board.ts`).
 *
 * A destination stays unchosen, and is asked at resolution, when the units that
 * Move are only known there (a step before the Move picks or creates them) and
 * for the items put on the Chain before this rule was applied.
 */

import type { Draft } from "immer";
import type { EngineRules } from "../chain";
import type { DecisionRequest } from "../decision-kinds";
import type { CardDefinitionMap, ChainItem, GameState, Seat } from "../types";
import type { ExecutorFrame, StepEnv } from "./interpreter";
import { chosenLocations, moveActor, type MoveStep } from "./steps/board";
import type { Step } from "./step";
import {
  effectOfItem,
  evalCtxOf,
  executionBind,
  executionView,
  frameOfItem,
  ifAtPlay,
  walkPlayed,
} from "./targets";

/** No destination could be chosen as it was played: that Move does nothing (355.4). */
export const NO_DESTINATION = "";

/** The name of a `move` step's destination in the frame: the units that Move. */
export function moveKey(step: MoveStep): string {
  const { units } = step;
  if (typeof units === "string") return units;
  return "bound" in units ? units.bound : JSON.stringify(units);
}

/** The key of a destination choice among a play's choices (`FinalizationRequest.answers`). */
export function destinationChoiceKey(key: string): string {
  return `destination:${key}`;
}

export interface PendingDestination {
  /** The key in `frame.destinations` (`executionBind`). */
  readonly key: string;
  readonly seat: Seat;
  /** The Base (`"base"`) and battlefields offered; empty when there is nowhere to go. */
  readonly options: readonly string[];
  readonly request: DecisionRequest;
}

/** The `move` steps of `program` that choose a destination as it is played. */
function chosenMoves(
  state: GameState,
  program: Step | undefined,
  frame: ExecutorFrame,
  defs: CardDefinitionMap,
  rules: Pick<EngineRules, "effectProviders">,
): MoveStep[] {
  const moves: MoveStep[] = [];
  const ctx = evalCtxOf(frame, defs, rules);
  walkPlayed(
    program,
    frame.modes,
    (step) => ifAtPlay(state, step, ctx),
    (step) => {
      if (step.kind === "move" && step.to === "chosen") moves.push(step);
    },
  );
  return moves;
}

/**
 * The destinations `execution` of `item` still has to choose, in the order of
 * its Moves. A Move whose units nothing chose yet is left for resolution.
 */
export function pendingDestinations(
  state: GameState,
  item: ChainItem,
  defs: CardDefinitionMap,
  rules: EngineRules,
  execution: number,
): PendingDestination[] {
  if (rules.destinationsAtResolution === true) return [];
  const view = executionView(item, execution);
  const frame = view.frame!;
  const chosen = item.frame?.destinations;
  const moves = chosenMoves(state, effectOfItem(state, item, defs), frame, defs, rules);
  return moves.flatMap((step) => {
    const key = executionBind(moveKey(step), execution);
    if (chosen !== undefined && Object.hasOwn(chosen, key)) return [];
    const asked = destinationRequest(state, step, item, frame, defs, rules, execution);
    return asked === null ? [] : [{ key, ...asked }];
  });
}

/** What `step` offers now as the destination, or null when its units are not known yet. */
export function destinationRequest(
  state: GameState,
  step: MoveStep,
  item: ChainItem,
  frame: ExecutorFrame,
  defs: CardDefinitionMap,
  rules: EngineRules,
  execution: number,
): Omit<PendingDestination, "key"> | null {
  const { units } = step;
  if (
    typeof units !== "string" &&
    "bound" in units &&
    !Object.hasOwn(frame.targets, units.bound) &&
    !Object.hasOwn(frame.bindings, units.bound)
  ) {
    return null;
  }
  const env = {
    frame,
    evalCtx: evalCtxOf(frame, defs, rules),
    ctx: { defs, rules, events: [] },
  } as unknown as StepEnv;
  const seat = moveActor(state, step, env);
  const found = chosenLocations(state, step, env, seat);
  const options = found?.options ?? [];
  return {
    seat,
    options,
    request: {
      kind: "chooseLocation",
      options,
      move: true,
      units: found?.units ?? [],
      ...(item.kind === "card" && item.sourceId !== undefined && item.sourceId !== null
        ? { source: item.sourceId }
        : {}),
      ...(execution === 1 ? {} : { execution }),
    },
  };
}

export function recordDestination(item: Draft<ChainItem>, key: string, destination: string): void {
  item.frame ??= frameOfItem(item as ChainItem) as Draft<ExecutorFrame>;
  const frame = item.frame as { destinations?: Record<string, string> };
  frame.destinations = { ...frame.destinations, [key]: destination };
}
