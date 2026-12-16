/**
 * Additional Turns (734–738): "take a turn after this".
 *
 * The turn order is a looping queue of turns (736). An effect that says "take
 * a turn after this" inserts a temporary turn owned by its player at the front
 * of `TurnState.extraTurns`: the example of 738 puts the most recently queued
 * turn first (LIFO), before the turns queued earlier and then the regular
 * order (737). An Additional Turn does not change the turn order, so the
 * regular turn that follows is the one after the turn the extras were inserted
 * into: `TurnState.extraTurn.after` remembers its owner while an Additional
 * Turn is being played.
 *
 * A turn-spanning window that ends with its controller's next turn
 * (`untilYourNextTurn`) is recalculated when an Additional Turn enters the
 * queue, since the controller's next turn in the queue may have moved.
 *
 * Pure data, no imports from the rest of the engine but its types: `turn.ts`
 * (the walk) and `layers.ts` (durations counted in turns) both read it.
 */

import type { Draft } from "immer";
import { opponentOf, type GameState, type Seat, type TurnState } from "./types";

/**
 * The turn number in whose Ending Special Cleanup `controller`'s next turn in
 * the queue ends: the first upcoming turn owned by `controller`, Additional
 * Turns included (734–738).
 */
export function untilYourNextTurnEnd(
  turn: Pick<TurnState, "number" | "turnPlayer" | "extraTurn" | "extraTurns">,
  controller: Seat,
): number {
  const { number } = turn;
  return (
    number + 1 + upcomingTurnOwners(turn, (turn.extraTurns?.length ?? 0) + 2).indexOf(controller)
  );
}

/**
 * 735, 738: queue an Additional Turn for `seat` at the front of the queue:
 * the official example of 738 takes the most recently queued Additional Turn
 * first (LIFO). Also recalculates every open "until your next turn" window,
 * since whose next turn is next may have changed.
 */
export function queueExtraTurn(draft: Draft<GameState>, seat: Seat): void {
  draft.turn.extraTurns = [seat, ...(draft.turn.extraTurns ?? [])];
  recalculateNextTurnWindows(draft);
}

/** Recalculate `endsAfterTurn` of the open "until your next turn" windows. */
function recalculateNextTurnWindows(draft: Draft<GameState>): void {
  const endFor = (controller: Seat) => untilYourNextTurnEnd(draft.turn, controller);
  const endingPhaseEndFor = (controller: Seat) =>
    draft.turn.turnPlayer === controller ? draft.turn.number : endFor(controller);
  for (const effect of draft.effects) {
    if (effect.controller === undefined) continue;
    if (effect.duration === "untilYourNextTurn") {
      effect.endsAfterTurn = endFor(effect.controller);
    } else if (effect.duration === "untilYourNextEndingPhase") {
      effect.endsAfterTurn = endingPhaseEndFor(effect.controller);
    }
  }
  for (const effect of draft.replacements) {
    const controller = effect.controller;
    if (controller === null) continue;
    if (effect.script?.duration === "untilYourNextTurn") {
      effect.script.endsAfterTurn = endFor(controller);
    } else if (effect.script?.duration === "untilYourNextEndingPhase") {
      effect.script.endsAfterTurn = endingPhaseEndFor(controller);
    }
    if (effect.prevent?.duration === "untilYourNextTurn") {
      effect.prevent.endsAfterTurn = endFor(controller);
    } else if (effect.prevent?.duration === "untilYourNextEndingPhase") {
      effect.prevent.endsAfterTurn = endingPhaseEndFor(controller);
    }
  }
  for (const instance of draft.delayed) {
    if (instance.duration === "untilYourNextTurn") {
      instance.endsAfterTurn = endFor(instance.controller);
    } else if (instance.duration === "untilYourNextEndingPhase") {
      instance.endsAfterTurn = endingPhaseEndFor(instance.controller);
    }
  }
}

/**
 * The player whose regular turn the queue continues from: the Turn Player,
 * or, in an Additional Turn, the owner of the regular turn it was inserted
 * after (737).
 */
export function queuePosition(turn: Pick<TurnState, "turnPlayer" | "extraTurn">): Seat {
  return turn.extraTurn?.after ?? turn.turnPlayer;
}

/**
 * The owners of the turns that come after the current one, in order (736–738):
 * the queued Additional Turns, then the regular turns in the order set by the
 * First Player. Lists `count` of them.
 */
export function upcomingTurnOwners(
  turn: Pick<TurnState, "turnPlayer" | "extraTurn" | "extraTurns">,
  count: number,
): Seat[] {
  const owners: Seat[] = [...(turn.extraTurns ?? [])].slice(0, count);
  let regular = queuePosition(turn);
  while (owners.length < count) {
    regular = opponentOf(regular);
    owners.push(regular);
  }
  return owners;
}
