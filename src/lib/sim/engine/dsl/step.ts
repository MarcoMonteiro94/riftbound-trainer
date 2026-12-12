/**
 * `Step`: one instruction of an effect. The union is open: each kind lives in
 * `StepKinds`, and the issues that add actions (draw, kill, buff…) extend it
 * from their own file with
 *
 *     declare module "@/lib/sim/engine/dsl/step" {
 *       interface StepKinds { draw: DrawStep }
 *     }
 *
 * An action step that produces something names it with `bind`; later steps
 * read it with `{ bound: name }`. `validateScript` checks action steps
 * generically (every `{ bound }` inside is a read); an action that nests
 * other steps must teach it to walk them. This file holds only the control
 * nodes.
 */

import type { DelayedAbility } from "./ability";
import type { Amount } from "./amount";
import type { Condition } from "./condition";
import type { CostExpr } from "./cost";

/** Do each step in order. */
export interface SequenceStep {
  readonly kind: "sequence";
  readonly steps: readonly Step[];
}

/** "If …, … (otherwise …)". */
export interface IfStep {
  readonly kind: "if";
  readonly condition: Condition;
  readonly then: Step;
  readonly else?: Step;
}

/** "You may …": the controller chooses whether to do `step`. */
export interface MayStep {
  readonly kind: "may";
  readonly step: Step;
}

/** "Choose one —" (or `count` of the modes). */
export interface ChooseModeStep {
  readonly kind: "chooseMode";
  readonly count: number;
  readonly modes: readonly Step[];
}

/** Do `step` `times` times. */
export interface RepeatStep {
  readonly kind: "repeat";
  readonly times: Amount;
  readonly step: Step;
}

/** "You may pay [cost] to …": a cost inside an instruction (204.3). */
export interface PayToDoStep {
  readonly kind: "payToDo";
  readonly cost: CostExpr;
  readonly step: Step;
}

/**
 * "If you do, …": follows a `may` or `payToDo` in the same sequence and runs
 * when its option was taken.
 */
export interface IfYouDidStep {
  readonly kind: "ifYouDid";
  readonly then: Step;
  readonly else?: Step;
}

/**
 * "Do this: …": a Reflexive Trigger (387–389). It only appears inside an
 * effect, and puts `step` on the chain as its own item.
 */
export interface DoThisStep {
  readonly kind: "doThis";
  readonly step: Step;
}

/** Creates a Delayed Ability (390–393): it is never printed, only created. */
export interface CreateDelayedStep {
  readonly kind: "createDelayed";
  readonly delayed: DelayedAbility;
}

/** Every step kind, keyed by `kind`. Open: extend it with declaration merging. */
export interface StepKinds {
  sequence: SequenceStep;
  if: IfStep;
  may: MayStep;
  chooseMode: ChooseModeStep;
  repeat: RepeatStep;
  payToDo: PayToDoStep;
  ifYouDid: IfYouDidStep;
  doThis: DoThisStep;
  createDelayed: CreateDelayedStep;
}

export type StepKind = keyof StepKinds;
export type Step = StepKinds[StepKind];

/** The control nodes defined here; every other kind is an action. */
export const CONTROL_STEP_KINDS = [
  "sequence",
  "if",
  "may",
  "chooseMode",
  "repeat",
  "payToDo",
  "ifYouDid",
  "doThis",
  "createDelayed",
] as const satisfies readonly StepKind[];
