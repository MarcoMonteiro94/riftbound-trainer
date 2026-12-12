import { describe, expect, it } from "vitest";
import {
  applyIntent,
  canonicalJson,
  createGame,
  hashState,
  hashValue,
  fnv1a64,
  IllegalIntentError,
  legalIntents,
  replay,
  SEATS,
  type GameEvent,
  type GameState,
  type IntentInput,
} from "@/lib/sim/engine";
import { DECK_DEFS, duelConfig } from "@/lib/sim/client/fixtures/decks";

const DEFS = DECK_DEFS;

/** A short log: both mulligans (the second one swaps a card), startGame, a few plays. */
function recordLog(seed: number, steps = 30): IntentInput[] {
  let state = createGame(duelConfig(seed), DEFS);
  const log: IntentInput[] = [];
  for (let i = 0; i < steps && state.status.kind !== "finished"; i++) {
    const options = SEATS.flatMap((seat) =>
      legalIntents(state, seat, DEFS).filter((intent) => intent.type !== "concede"),
    );
    const intent =
      options.find((o) => o.type === "mulligan" && o.cardIds.length === 1) ??
      options.find((o) => o.type === "playCard") ??
      options[0];
    if (!intent) break;
    log.push(intent);
    state = applyIntent(state, intent, DEFS).state;
  }
  return log;
}

describe("canonicalJson / hashValue", () => {
  it("does not depend on key insertion order", () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe('{"a":[2,{"c":4,"d":3}],"b":1}');
    expect(hashValue({ a: 1, b: 2 })).toBe(hashValue({ b: 2, a: 1 }));
  });

  it("hashes with FNV-1a 64-bit over UTF-8 bytes (reference vectors)", () => {
    expect(fnv1a64("")).toBe("cbf29ce484222325");
    expect(fnv1a64("a")).toBe("af63dc4c8601ec8c");
    expect(fnv1a64("foobar")).toBe("85944171f73967e8");
    expect(fnv1a64("é")).toBe("0ac21707b7181e01");
    expect(hashValue({ a: 1 })).toBe(fnv1a64('{"a":1}'));
  });
});

describe("replay", () => {
  const config = duelConfig(2024);
  const log = recordLog(2024);

  it("plays the log on top of createGame and matches applying the intents one by one", () => {
    let state: GameState = createGame(config, DEFS);
    const events: GameEvent[] = [];
    for (const intent of log) {
      const result = applyIntent(state, intent, DEFS);
      state = result.state;
      events.push(...result.events);
    }
    const replayed = replay(config, log, DEFS);
    expect(replayed.state).toEqual(state);
    expect(replayed.events).toEqual(events);
    expect(hashState(replayed.state)).toBe(hashState(state));
    expect(replayed.state.seq).toBe(log.length);
  });

  it("gives the same hash on every run", () => {
    expect(hashState(replay(config, log, DEFS).state)).toBe(
      hashState(replay(config, log, DEFS).state),
    );
  });

  it("with an empty log is the state createGame builds", () => {
    expect(replay(config, [], DEFS)).toEqual({ state: createGame(config, DEFS), events: [] });
  });

  it("throws the rejection of an illegal intent in the log", () => {
    expect(() => replay(config, [{ type: "endTurn", seat: "p1" }], DEFS)).toThrow(
      IllegalIntentError,
    );
  });
});

describe("the seed", () => {
  it("changes the hash after setup, beyond the rng state itself", () => {
    const states = [1, 2, 3, 4].map((seed) => createGame(duelConfig(seed), DEFS));
    expect(new Set(states.map(hashState)).size).toBe(4);
    // The shuffles, battlefields and First Player differ, not only `rng`.
    const withoutRng = states.map((state) => hashState({ ...state, rng: { state: 0 } }));
    expect(new Set(withoutRng).size).toBe(4);
  });
});
