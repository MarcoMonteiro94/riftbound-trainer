/**
 * Points and the end of the game (194–196).
 *
 * Every change to a player's points goes through `gainPoints` / `losePoints`,
 * so future replacement effects have one place to hook into. A player wins
 * when a Cleanup finds them at or above the Victory Score with more points
 * than every opponent (323.1, `CLEANUP_STEPS.victory`), or at once through
 * `winGame` (195, a concession, a Burn Out loss). Once the game is over
 * nothing else happens (196): `runTasks` and the turn walk stop.
 */

import type { Draft } from "immer";
import { activeEffects, definitionsMayHavePassiveOp } from "./dsl/passives";
import { VICTORY_SCORE_EFFECTS } from "./effect-filters";
import { InternalEngineError } from "./errors";
import type { EffectProvider } from "./layers";
import {
  SEATS,
  type CardDefinitionMap,
  type GameEndReason,
  type GameEvent,
  type GameState,
  type Seat,
} from "./types";

/** Where a change of points comes from (194.1): read by future replacement effects. */
export type PointSource = "burnOut" | "conquer" | "hold" | "effect";

function assertAmount(name: string, amount: number): void {
  if (!Number.isInteger(amount) || amount < 0) {
    throw new InternalEngineError(`${name}: amount must be a non-negative integer, got ${amount}`);
  }
}

/**
 * `seat` gains `amount` points (194.1). Returns the `pointsGained` event, or
 * nothing for 0. Victory is checked by the next Cleanup (323.1), not here.
 * `source` is what replacement effects on gaining points read; the Burn Out
 * point goes through `perform` (a `gainPoints` event) so they can apply.
 */
export function gainPoints(
  draft: Draft<GameState>,
  seat: Seat,
  amount: number,
  source: PointSource,
): GameEvent[] {
  assertAmount("gainPoints", amount);
  if (amount === 0) return [];
  draft.players[seat].points += amount;
  if (source === "hold") draft.turnCounters.heldPoints[seat] += amount;
  return [{ kind: "pointsGained", seat, amount }];
}

/**
 * `seat` loses up to `amount` points: never below 0 (194.4.a). Returns the
 * `pointsLost` event with the points actually lost; a player with 0 points
 * loses nothing, so nothing happens and no event is emitted (194.4.b).
 */
export function losePoints(
  draft: Draft<GameState>,
  seat: Seat,
  amount: number,
  source: PointSource,
): GameEvent[] {
  assertAmount("losePoints", amount);
  void source;
  const lost = Math.min(amount, draft.players[seat].points);
  if (lost === 0) return [];
  draft.players[seat].points -= lost;
  return [{ kind: "pointsLost", seat, amount: lost }];
}

/**
 * `seat` wins and the game ends now (195–196): the Outstanding Tasks and any
 * pending decision are discarded and nobody holds Priority, since nothing happens after the end.
 * Returns the `gameEnded` event. Ending a finished game is an engine bug.
 */
export function winGame(draft: Draft<GameState>, seat: Seat, reason: GameEndReason): GameEvent {
  if (draft.status.kind === "finished") {
    throw new InternalEngineError(
      `winGame: the game is already over (won by ${draft.status.winner})`,
    );
  }
  draft.status = { kind: "finished", winner: seat, reason };
  draft.pendingTasks = [];
  draft.pendingDecision = null;
  // Nobody holds Priority in a finished game (`awardPriority` agrees).
  draft.chain.priority = null;
  return { kind: "gameEnded", winner: seat, reason };
}

/**
 * 194–196: the Victory Score now, including rule modifiers in play ("Increase
 * the points needed to win the game by 1", Aspirant's Climb). Without
 * definitions (a test or a bare state) it is the printed `victoryScore`.
 */
export function victoryScoreOf(
  state: GameState,
  defs?: CardDefinitionMap,
  providers?: readonly EffectProvider[],
): number {
  if (defs === undefined) return state.victoryScore;
  if (
    !definitionsMayHavePassiveOp(defs, "victoryScore") &&
    !state.effects.some((effect) => effect.op.kind === "victoryScore") &&
    state.delayed.length === 0
  ) {
    return state.victoryScore;
  }
  let bonus = 0;
  for (const effect of activeEffects(state, defs, providers, VICTORY_SCORE_EFFECTS)) {
    if (effect.op.kind === "victoryScore") bonus += effect.op.amount;
  }
  return state.victoryScore + bonus;
}

/**
 * 323.1, 474: the player at or above the Victory Score with more points than
 * every opponent, or null (a tie at the top wins nothing).
 */
export function victoryWinner(
  state: GameState,
  defs?: CardDefinitionMap,
  providers?: readonly EffectProvider[],
): Seat | null {
  const needed = victoryScoreOf(state, defs, providers);
  for (const seat of SEATS) {
    const points = state.players[seat].points;
    if (points < needed) continue;
    if (SEATS.every((other) => other === seat || state.players[other].points < points)) {
      return seat;
    }
  }
  return null;
}
