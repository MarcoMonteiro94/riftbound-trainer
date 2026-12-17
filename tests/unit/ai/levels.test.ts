import { describe, expect, it } from "vitest";
import {
  BOT_LEVELS,
  botInput,
  botRng,
  createBot,
  createHeuristicBot,
  heuristicBot,
  isBotLevel,
  LEVEL_BUDGETS,
  LEVEL_NOISE,
  playMatch,
  poolFromConfig,
  type BotLevel,
  type CreateBotOptions,
} from "@/lib/sim/ai";
import {
  applyIntent,
  createGame,
  hashState,
  legalIntents,
  replay,
  SEATS,
  type IntentInput,
} from "@/lib/sim/engine";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";

const config = duelConfigF2(1);
const options: CreateBotOptions = {
  pool: poolFromConfig(config),
  defs: DECK_DEFS,
};

describe("createBot", () => {
  it("lists the four levels in order of strength", () => {
    expect([...BOT_LEVELS]).toEqual(["facil", "normal", "dificil", "mestre"]);
    expect(isBotLevel("mestre")).toBe(true);
    expect(isBotLevel("expert")).toBe(false);
    expect(LEVEL_BUDGETS.dificil).toBeLessThan(LEVEL_BUDGETS.mestre);
  });

  it("names each bot after its level", () => {
    for (const level of BOT_LEVELS) expect(createBot(level, 1, options).name).toBe(level);
  });

  it("rejects an unknown level, a non-integer seed and a search level without a pool", () => {
    expect(() => createBot("expert" as BotLevel, 1, options)).toThrow(/unknown level/);
    expect(() => createBot("normal", 1.5)).toThrow(/seed/);
    expect(() => createBot("dificil", 1)).toThrow(/card pool/);
    expect(() => createBot("mestre", 1, { pool: poolFromConfig(config) })).toThrow(/card pool/);
    // facil and normal do not search: no pool needed.
    expect(createBot("facil", 1).name).toBe("facil");
    expect(createBot("normal", 1).name).toBe("normal");
  });

  it("chooses a legal intent, never a concession, without mutating the input", () => {
    const state = createGame(config, DECK_DEFS);
    const seat = state.turn.firstPlayer;
    for (const level of BOT_LEVELS) {
      const input = botInput(state, seat, DECK_DEFS, { rng: botRng(12, seat, state.seq) });
      const snapshot = JSON.stringify(input);
      const intent = createBot(level, 3, options).choose(input);
      expect(input.legal, level).toContainEqual(intent);
      expect(intent.type, level).not.toBe("concede");
      expect(JSON.stringify(input), level).toBe(snapshot);
    }
  });

  it("is deterministic: the same seed and input give the same choice at every level", () => {
    const state = createGame(config, DECK_DEFS);
    const seat = state.turn.firstPlayer;
    for (const level of BOT_LEVELS) {
      const choose = (): IntentInput =>
        createBot(level, 9, options).choose(
          botInput(state, seat, DECK_DEFS, { rng: botRng(4, seat, state.seq) }),
        );
      expect(choose(), level).toEqual(choose());
    }
  });

  it("plays the same opening twice from the same seeds, and the log replays", () => {
    const play = (level: BotLevel) =>
      playMatch(
        duelConfigF2(2),
        DECK_DEFS,
        { p1: createBot(level, 5, options), p2: createBot("normal", 6, options) },
        { maxSteps: 30, botSeed: 7 },
      );
    for (const level of BOT_LEVELS) {
      const first = play(level);
      const second = play(level);
      expect(second.log, level).toEqual(first.log);
      expect(hashState(second.state), level).toBe(hashState(first.state));
      expect(hashState(replay(duelConfigF2(2), first.log, DECK_DEFS).state), level).toBe(
        hashState(first.state),
      );
    }
  }, 300_000);

  it("plays whole matches to the end at the levels that do not search, deterministically", () => {
    const play = (level: BotLevel) =>
      playMatch(
        duelConfigF2(3),
        DECK_DEFS,
        { p1: createBot(level, 1, options), p2: createBot(level, 2, options) },
        { maxSteps: 2_000, botSeed: 5 },
      );
    for (const level of ["facil", "normal"] as const) {
      const first = play(level);
      expect(first.finished, level).toBe(true);
      expect(
        first.log.some((intent) => intent.type === "concede"),
        level,
      ).toBe(false);
      expect(play(level).log, level).toEqual(first.log);
    }
  }, 120_000);

  it("calibrates the noise ladder in order and keeps the seeded tie-break deterministic", () => {
    expect(LEVEL_NOISE.facil).toBeGreaterThan(LEVEL_NOISE.normal);
    expect(LEVEL_NOISE.normal).toBeGreaterThan(LEVEL_NOISE.dificil);
    expect(LEVEL_NOISE.dificil).toBeGreaterThan(LEVEL_NOISE.mestre);
    expect(LEVEL_NOISE.mestre).toBe(0);
    const state = createGame(config, DECK_DEFS);
    const seat = state.turn.firstPlayer;
    const input = botInput(state, seat, DECK_DEFS, { rng: botRng(1, seat, state.seq) });
    const picks = (level: BotLevel) =>
      new Set(
        Array.from({ length: 40 }, (_, seed) =>
          JSON.stringify(createBot(level, seed, options).choose(input)),
        ),
      );
    expect(picks("facil").size).toBeGreaterThan(1);
    expect(picks("normal").size).toBeGreaterThan(1);
    expect(picks("dificil").size).toBeGreaterThan(1);
  });
});

describe("search time budget (#602)", () => {
  /** Reaches a Main phase with several legal actions (past mulligan/start). */
  function mainInput() {
    let state = createGame(config, DECK_DEFS);
    for (let i = 0; i < 20; i++) {
      const legal = SEATS.flatMap((seat) => legalIntents(state, seat, DECK_DEFS));
      const mulligan = legal.find(
        (intent) => intent.type === "mulligan" && intent.cardIds.length === 0,
      );
      if (mulligan) {
        state = applyIntent(state, mulligan, DECK_DEFS).state;
        continue;
      }
      const start = legal.find((intent) => intent.type === "startGame");
      if (start) {
        state = applyIntent(state, start, DECK_DEFS).state;
        continue;
      }
      break;
    }
    const seat = state.turn.turnPlayer;
    return {
      state,
      seat,
      input: botInput(state, seat, DECK_DEFS, { rng: botRng(3, seat, state.seq) }),
    };
  }

  it("stops at the deadline and falls back to the heuristic's first candidate", () => {
    const { input } = mainInput();
    const pool = poolFromConfig(config);
    let ticks = 0;
    const clock = () => {
      ticks++;
      return ticks * 100_000;
    };
    const bot = createBot("mestre", 3, { pool, defs: DECK_DEFS, now: clock });
    const intent = bot.choose(input);
    expect(input.legal).toContainEqual(intent);
    expect(ticks).toBeGreaterThan(0);
    const fast = createBot("mestre", 3, { pool, defs: DECK_DEFS, now: () => 0 });
    expect(fast.choose(input)).toEqual(
      createBot("mestre", 3, { pool, defs: DECK_DEFS }).choose(input),
    );
  });

  it("rejects a non-positive time budget", () => {
    expect(() =>
      createBot("dificil", 1, {
        pool: poolFromConfig(config),
        defs: DECK_DEFS,
        now: () => 0,
        timeLimitMs: 0,
      }),
    ).toThrow(/timeLimitMs/);
  });
});

describe("createHeuristicBot noise", () => {
  it("rejects a negative or non-finite noise", () => {
    expect(() => createHeuristicBot(undefined, { noise: -1 })).toThrow(/noise/);
    expect(() => createHeuristicBot(undefined, { noise: Number.NaN })).toThrow(/noise/);
  });

  it("without noise it picks exactly as heuristicBot does", () => {
    const state = createGame(config, DECK_DEFS);
    const seat = state.turn.firstPlayer;
    const input = botInput(state, seat, DECK_DEFS, { rng: botRng(8, seat, state.seq) });
    expect(createHeuristicBot(undefined, { noise: 0 }).choose(input)).toEqual(
      heuristicBot.choose(input),
    );
  });
});
