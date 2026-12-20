/**
 * Smoke test: a deterministic bot plays 10 full turns of a Duel. It takes the
 * first legal intent that is not `concede`, preferring `playCard`. At every
 * step each legal intent of both seats must be accepted by `applyIntent` and
 * conservation must hold.
 */

import { describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  createGame,
  hashState,
  legalIntents,
  opponentOf,
  RUNES_PER_CHANNEL_PHASE,
  SECOND_PLAYER_EXTRA_RUNES,
  SEATS,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS, duelConfig } from "@/lib/sim/client/fixtures/decks";

const DEFS = DECK_DEFS;
const TURNS = 10;
const MAX_STEPS = 2000;

/** The bot's pick for `seat`, or null when it has nothing but `concede`. */
function botPick(intents: readonly IntentInput[]): IntentInput | null {
  const options = intents.filter((intent) => intent.type !== "concede");
  return options.find((intent) => intent.type === "playCard") ?? options[0] ?? null;
}

interface SmokeResult {
  readonly state: GameState;
  readonly log: IntentInput[];
  readonly recycled: Record<Seat, number>;
}

/** Play until the 10th turn has ended (the 11th has begun). */
function playTurns(seed: number): SmokeResult {
  let state = createGame(duelConfig(seed), DEFS);
  const log: IntentInput[] = [];
  const recycled: Record<Seat, number> = { p1: 0, p2: 0 };
  for (let step = 0; state.turn.number <= TURNS; step++) {
    if (step >= MAX_STEPS) throw new Error(`No progress after ${MAX_STEPS} steps`);
    assertConservation(state);

    const picks: IntentInput[] = [];
    for (const seat of SEATS) {
      const intents = legalIntents(state, seat, DEFS);
      // Property: every intent offered is accepted on this very state.
      for (const intent of intents) {
        expect(() => applyIntent(state, intent, DEFS), JSON.stringify(intent)).not.toThrow();
      }
      const pick = botPick(intents);
      if (pick) picks.push(pick);
    }
    // One seat acts at a moment, except the simultaneous mulligan (#1030).
    const pending = state.turn.mulliganPending;
    expect(picks).toHaveLength(
      state.turn.phase === "mulligan" ? Number(pending.p1) + Number(pending.p2) : 1,
    );

    const result = applyIntent(state, picks[0]!, DEFS);
    for (const event of result.events) {
      if (event.kind === "runeActivated" && event.ability === "recycle") recycled[event.seat] += 1;
    }
    log.push(picks[0]!);
    state = result.state;
  }
  assertConservation(state);
  return { state, log, recycled };
}

const runesOnBoard = (state: GameState, seat: Seat) =>
  state.players[seat].base.filter((id) => DEFS[state.cards[id]!.defId]!.type === "rune").length;

describe("smoke: 10 turns of bot play", () => {
  const seed = 11;
  const run = playTurns(seed);

  it("ends 10 turns without error, in the 11th turn's Main Phase", () => {
    expect(run.state.status.kind).toBe("playing");
    expect(run.state.turn.number).toBe(TURNS + 1);
    expect(run.state.turn.phase).toBe("main");
    expect(run.log.some((intent) => intent.type === "playCard")).toBe(true);
    expect(run.log.filter((intent) => intent.type === "endTurn")).toHaveLength(TURNS);
  });

  it("channeled exactly the runes of 315.3.b and 487.7", () => {
    const first = run.state.turn.firstPlayer;
    const second = opponentOf(first);
    // 11 turns started: 6 for the First Player, 5 for the other.
    expect(run.state.turn.turnsStarted).toEqual({ [first]: 6, [second]: 5 });
    const channeled = {
      [first]: 6 * RUNES_PER_CHANNEL_PHASE, // 12
      [second]: 5 * RUNES_PER_CHANNEL_PHASE + SECOND_PLAYER_EXTRA_RUNES, // 11
    } as Record<Seat, number>;
    expect(channeled).toEqual({ [first]: 12, [second]: 11 });
    for (const seat of SEATS) {
      // A recycled rune left the board for the bottom of its Rune Deck (164.2).
      expect(runesOnBoard(run.state, seat) + run.recycled[seat]).toBe(channeled[seat]);
    }
  });

  it("is stable across runs of the same seed", () => {
    const again = playTurns(seed);
    expect(again.log).toEqual(run.log);
    expect(hashState(again.state)).toBe(hashState(run.state));
    expect(hashState(run.state)).toMatchInlineSnapshot(`"13dfcdf8200e87c7"`);
  });
});
