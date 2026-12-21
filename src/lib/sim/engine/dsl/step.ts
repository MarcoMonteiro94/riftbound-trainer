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
import type { Condition, SeatOrder } from "./condition";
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
  /**
   * "that hasn't been chosen this turn": each mode of this ability can be
   * chosen at most once per turn; the modes already chosen are not offered
   * (`modes.ts`, kept in `GameState.abilityUses`).
   */
  readonly excludeChosenThisTurn?: true;
}

/**
 * "Each player …": do `step` once for every seat, one seat after the other,
 * with that seat as the acting player ("you", friendly/enemy, choices and
 * costs are read relative to it). Decisions go to the seat acting now; the
 * explicit `order` keeps the sequence deterministic.
 */
export interface EachPlayerStep {
  readonly kind: "eachPlayer";
  readonly step: Step;
  /** Which seat acts first: the Turn Player (default), the actor, or its opponent. */
  readonly order?: SeatOrder;
  /** Binds the list of seats whose iteration did something (for "each opponent who did"). */
  readonly bind?: string;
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
  /** Read `paidAdditional` instead of the previous instruction's `did`. */
  readonly additional?: string;
  readonly then: Step;
  readonly else?: Step;
}

/**
 * "Do this: …": a Reflexive Trigger (387–389). It only appears inside an
 * effect. When executed it creates `step` as its own Pending item on the
 * chain (389.1), `times` of them ("Do this N times", 388.1.a), in order
 * (389.2); the pipeline finalizes each one, with its own targets and modes.
 * `may`: "you may" at its start, decided when it is finalized (388.4);
 * declining removes the item.
 */
export interface DoThisStep {
  readonly kind: "doThis";
  readonly times?: number;
  readonly may?: true;
  readonly step: Step;
}

/**
 * "Do the following based on …": one Reflexive Trigger for every branch whose
 * condition holds (not a choose-one). Several created at once are ordered by
 * their controller (389.2); `label` names each in the order prompt.
 */
export interface DoThisWhenStep {
  readonly kind: "doThisWhen";
  readonly branches: readonly DoThisWhenBranch[];
}

export interface DoThisWhenBranch {
  readonly condition?: Condition;
  readonly step: Step;
  /** Short English label for the trigger-order prompt. */
  readonly label?: string;
}

/**
 * How many modes a `doModes` takes: exactly n ("Do one/two of the following")
 * or up to n ("Do up to two of the following", none included).
 */
export type ModePick = number | { readonly upTo: number };

/**
 * "Do one of the following" / "Do X of the following" (388.1.b): Reflexive
 * Triggers among which the controller chooses as the step is executed. Each
 * chosen mode becomes its own Pending item (389.1), in the order the modes
 * are written (389.2). A mode is chosen at most once unless `repeat`.
 */
export interface DoModesStep {
  readonly kind: "doModes";
  readonly pick: ModePick;
  readonly repeat?: true;
  readonly modes: readonly (readonly Step[])[];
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
  eachPlayer: EachPlayerStep;
  repeat: RepeatStep;
  payToDo: PayToDoStep;
  ifYouDid: IfYouDidStep;
  doThis: DoThisStep;
  doThisWhen: DoThisWhenStep;
  doModes: DoModesStep;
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
  "eachPlayer",
  "repeat",
  "payToDo",
  "ifYouDid",
  "doThis",
  "doModes",
  "createDelayed",
] as const satisfies readonly StepKind[];
