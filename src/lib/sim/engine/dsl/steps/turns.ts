/**
 * The step of Additional Turns (734–738): "Take a turn after this."
 *
 * `takeExtraTurn` queues a temporary turn for `who` ("you" by default) right
 * after the current turn (735), at the front of the Additional Turns already
 * queued (738 example, LIFO); the turn walk (`turn.ts`) plays it. It reports
 * `did: true` and binds nothing. No decision is involved: whose turn it is
 * comes from the card.
 */

import { queueExtraTurn } from "../../extra-turns";
import { opponentOf } from "../../types";
import type { Whose } from "../condition";
import type { StepHandler } from "../interpreter";

/** 735: "take a turn after this". */
export interface TakeExtraTurnStep {
  readonly kind: "takeExtraTurn";
  readonly who?: Whose;
}

declare module "../step" {
  interface StepKinds {
    takeExtraTurn: TakeExtraTurnStep;
  }
}

const takeExtraTurn: StepHandler<TakeExtraTurnStep> = {
  run: (draft, step, env) => {
    const you = env.frame.controller;
    queueExtraTurn(draft, step.who === "opponent" ? opponentOf(you) : you);
    return { did: true, value: 1 };
  },
};

/** The handlers of this file, by step kind, for `STEP_HANDLERS`. */
export const TURN_STEP_HANDLERS: Readonly<Record<string, StepHandler>> = Object.freeze({
  takeExtraTurn: takeExtraTurn as StepHandler,
});
