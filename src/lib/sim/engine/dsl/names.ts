/**
 * Naming a tag or a card (135.2; The List, Fallen Feline) and the "as you play"
 * choice that persists on the object (Ivern - Friend to All, The List).
 *
 * - `chooseName { options?, among?, chooser?, bind, persist? }` asks a
 *   `chooseName` decision: one of `options`, or a free non-empty name when
 *   there are none (`among` tells `legalIntents` whether it is a tag or a
 *   spell). The chosen name binds as a string and, with `persist`, is written
 *   on the source object: `tag` adds it to `addedTags` (the object gains the
 *   tag), `namedTag` / `namedCard` records the tag or card name it named.
 *   Public data, so the opponent sees it in the projection.
 * - A card's `asPlayed` step runs in step 2 of playing it (before it enters
 *   the board) through `chooseAsPlayed`, using the finalization pipeline's
 *   chooser so the play is asked and repeated with the answer. The answer is
 *   stored on the card on the Chain, and `moveCard` carries it to the
 *   permanent when it enters the board (a new object elsewhere loses it, 124).
 */

import type { Draft } from "immer";
import type { DecisionRequest } from "../decision-kinds";
import { InternalEngineError } from "../errors";
import type { ChooseHook } from "../finalize";
import type { CardInstanceId, GameState } from "../types";
import type { PlayerExpr } from "./condition";
import { seatOfPlayer } from "./evaluate";
import type { StepHandler, StepOutcome } from "./interpreter";

/** A resolution or as-you-play naming choice: fixed `options` or a free name. */
export interface ChooseNameStep {
  readonly kind: "chooseName";
  /** Fixed names to choose among; absent: a free name. */
  readonly options?: readonly string[];
  /** What a free name names, for the legal candidates offered to bots. */
  readonly among?: "tag" | "spell";
  /** Who chooses; the acting seat by default. */
  readonly chooser?: PlayerExpr;
  readonly bind: string;
  /** Where the choice persists on the source object. */
  readonly persist?: "tag" | "namedTag" | "namedCard";
}

declare module "./step" {
  interface StepKinds {
    chooseName: ChooseNameStep;
  }
}

/** The decision a `chooseName` step asks. */
export function chooseNameRequest(step: ChooseNameStep): DecisionRequest & {
  readonly kind: "chooseName";
} {
  return {
    kind: "chooseName",
    ...(step.options === undefined ? {} : { options: step.options }),
    ...(step.among === undefined ? {} : { among: step.among }),
  };
}

/** Writes the chosen name on `cardId` according to `persist`. */
export function persistName(
  draft: Draft<GameState>,
  cardId: CardInstanceId,
  step: Pick<ChooseNameStep, "persist">,
  name: string,
): void {
  const card = draft.cards[cardId];
  if (!card) return;
  switch (step.persist) {
    case "tag": {
      const tags = card.addedTags === undefined ? [] : [...card.addedTags];
      if (!tags.includes(name)) tags.push(name);
      card.addedTags = tags;
      return;
    }
    case "namedTag":
      card.namedTag = name;
      return;
    case "namedCard":
      card.namedCard = name;
      return;
    case undefined:
      return;
  }
}

const chooseNameHandler: StepHandler<ChooseNameStep> = {
  run(draft, step, env): StepOutcome {
    const seat =
      step.chooser === undefined
        ? env.frame.controller
        : seatOfPlayer(draft, env.evalCtx, step.chooser, env.ctx.events);
    return { ask: chooseNameRequest(step), seat };
  },
  resume(draft, step, answer, env): StepOutcome {
    if (typeof answer !== "string") {
      throw new InternalEngineError("chooseName answers a name string");
    }
    if (env.frame.source !== null) {
      persistName(draft, env.frame.source, step, answer);
    }
    return { did: true, value: answer };
  },
};

/** The step handler of `chooseName`, for `STEP_HANDLERS`. */
export const CHOOSE_NAME_HANDLER: Readonly<Record<string, StepHandler>> = Object.freeze({
  chooseName: chooseNameHandler as StepHandler,
});

/** The key of a card's `asPlayed` choice among the play's answers (`AwaitedChoice.key`). */
export function asPlayedChoiceKey(step: ChooseNameStep): string {
  return `asPlayed:${step.bind}`;
}

/**
 * Step 2 of playing a card: the card's own `asPlayed` choice ("As you play me,
 * choose…"). It uses the pipeline's chooser, so a decision is asked before
 * anything happens and the play is repeated with the answer; the chosen name
 * is written on the card on the Chain and carried to the permanent.
 */
export function chooseAsPlayed(step: ChooseNameStep | undefined): ChooseHook {
  return (draft, item, env) => {
    if (step === undefined) return;
    if (!env.choose) throw new InternalEngineError("chooseAsPlayed needs a chooser");
    const key = asPlayedChoiceKey(step);
    const answer = env.choose(key, item.controller, chooseNameRequest(step));
    if (answer === undefined) return;
    if (typeof answer !== "string")
      throw new InternalEngineError("chooseName answers a name string");
    if (item.sourceId !== undefined) {
      persistName(draft, item.sourceId, step, answer);
    }
  };
}
