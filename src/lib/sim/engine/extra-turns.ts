/**
 * Additional Turns (734–738): "take a turn after this".
 *
 * The turn order is a looping queue of turns (736). An effect that says "take
 * a turn after this" appends a temporary turn owned by its player to
 * `TurnState.extraTurns`; those turns come right after the current one, in
 * the order the effects resolved (738), before the queue goes back to its
 * previously queued turns (737). An Additional Turn does not change the turn
 * order, so the regular turn that follows is the one after the turn the extras
 * were inserted into: `TurnState.extraTurn.after` remembers its owner while an
 * Additional Turn is being played.
 *
 * Pure data, no imports from the rest of the engine but its types: `turn.ts`
 * (the walk) and `layers.ts` (durations counted in turns) both read it.
 */

import type { Draft } from "immer";
import { opponentOf, type GameState, type Seat, type TurnState } from "./types";

/**
 * 735, 738: queue an Additional Turn for `seat`, after the ones already
 * queued. Effects resolve one at a time, so this is the resolution order.
 */
export function queueExtraTurn(draft: Draft<GameState>, seat: Seat): void {
  draft.turn.extraTurns = [...(draft.turn.extraTurns ?? []), seat];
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
