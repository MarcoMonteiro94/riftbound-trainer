/**
 * Smoke test with card scripts (#71): the synthetic decks hold fake scripts
 * (draw, buff, trigger, activated) and a deterministic bot plays 10 full
 * turns of a Duel. At every step each legal intent of both seats, the
 * `activateAbility` ones included, must be accepted by `applyIntent`, exactly
 * one seat may act, and conservation holds. The final hash is pinned: the
 * same seed always plays the same match.
 */

import { describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  createGame,
  hashState,
  legalIntents,
  replay,
  SEATS,
  type GameEvent,
  type GameState,
  type IntentInput,
} from "@/lib/sim/engine";
import { SCRIPTED_DEFS, scriptedDuelConfig } from "@/lib/sim/client/fixtures/scripted-decks";

const DEFS = SCRIPTED_DEFS;
const TURNS = 10;
const MAX_STEPS = 3000;

/**
 * The bot's pick: answer a decision (the candidates in turn), the setup, play
 * a card, activate an ability, then pass. It never concedes.
 */
function botPick(state: GameState, intents: readonly IntentInput[]): IntentInput | null {
  const decides = intents.filter((intent) => intent.type === "decide");
  if (decides.length > 0) return decides[state.seq % decides.length]!;
  const options = intents.filter((intent) => intent.type !== "concede");
  const first = (type: IntentInput["type"]) => options.find((intent) => intent.type === type);
  return (
    first("mulligan") ??
    first("startGame") ??
    first("playCard") ??
    first("activateAbility") ??
    options[0] ??
    null
  );
}

interface Run {
  readonly state: GameState;
  readonly log: IntentInput[];
  readonly events: GameEvent[];
}

function play(seed: number): Run {
  let state = createGame(scriptedDuelConfig(seed), DEFS);
  const log: IntentInput[] = [];
  const events: GameEvent[] = [];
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
      const pick = botPick(state, intents);
      if (pick) picks.push(pick);
    }
    const pending = state.turn.mulliganPending;
    expect(picks, `step ${step}`).toHaveLength(
      state.turn.phase === "mulligan" ? Number(pending.p1) + Number(pending.p2) : 1,
    );
    const result = applyIntent(state, picks[0]!, DEFS);
    log.push(picks[0]!);
    events.push(...result.events);
    state = result.state;
  }
  assertConservation(state);
  return { state, log, events };
}

describe("smoke with card scripts: 10 turns of bot play (#71)", () => {
  const seed = 11;
  const run = play(seed);

  it("ends 10 turns without error, in the 11th turn's Main Phase", () => {
    expect(run.state.status.kind).toBe("playing");
    expect(run.state.turn.number).toBe(TURNS + 1);
    expect(run.state.turn.phase).toBe("main");
    expect(run.log.filter((intent) => intent.type === "endTurn")).toHaveLength(TURNS);
  });

  it("plays scripted cards and activates abilities, so the new intents are exercised", () => {
    expect(run.log.some((intent) => intent.type === "activateAbility")).toBe(true);
    expect(run.events.some((event) => event.kind === "abilityActivated")).toBe(true);
    // The "draw 1" of the played units and spells, and the buff counter of a unit.
    expect(run.events.some((event) => event.kind === "cardsDrawn")).toBe(true);
    expect(run.events.some((event) => event.kind === "countersChanged")).toBe(true);
  });

  it("replays to the same final hash, pinned for the seed", () => {
    // Triggered scripts make every intent check slow, so the match is played once (with the
    // per-step property check) and its log is replayed: the replay is the second run.
    const replayed = replay(scriptedDuelConfig(seed), run.log, DEFS).state;
    expect(hashState(replayed)).toBe(hashState(run.state));
    expect(hashState(run.state)).toMatchInlineSnapshot(`"c4f7d5b34aaff328"`);
  });
});
