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
  playMatch,
  poolFromConfig,
  type BotLevel,
  type CreateBotOptions,
} from "@/lib/sim/ai";
import { createGame, hashState, replay, type IntentInput } from "@/lib/sim/engine";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";

const config = duelConfigF2(1);
const options = (seed: number): CreateBotOptions => ({
  seed,
  pool: poolFromConfig(config),
  defs: DECK_DEFS,
});

describe("createBot", () => {
  it("lists the four levels in order of strength", () => {
    expect([...BOT_LEVELS]).toEqual(["facil", "normal", "dificil", "mestre"]);
    expect(isBotLevel("mestre")).toBe(true);
    expect(isBotLevel("expert")).toBe(false);
    expect(LEVEL_BUDGETS.dificil).toBeLessThan(LEVEL_BUDGETS.mestre);
  });

  it("names each bot after its level", () => {
    for (const level of BOT_LEVELS) expect(createBot(level, options(1)).name).toBe(level);
  });

  it("rejects an unknown level, a non-integer seed and a search level without a pool", () => {
    expect(() => createBot("expert" as BotLevel, options(1))).toThrow(/unknown level/);
    expect(() => createBot("normal", { seed: 1.5 })).toThrow(/seed/);
    expect(() => createBot("dificil", { seed: 1 })).toThrow(/card pool/);
    expect(() => createBot("mestre", { seed: 1, pool: poolFromConfig(config) })).toThrow(
      /card pool/,
    );
    // facil and normal do not search: no pool needed.
    expect(createBot("facil", { seed: 1 }).name).toBe("facil");
    expect(createBot("normal", { seed: 1 }).name).toBe("normal");
  });

  it("chooses a legal intent, never a concession, without mutating the input", () => {
    const state = createGame(config, DECK_DEFS);
    const seat = state.turn.firstPlayer;
    for (const level of BOT_LEVELS) {
      const input = botInput(state, seat, DECK_DEFS, { rng: botRng(12, seat, state.seq) });
      const snapshot = JSON.stringify(input);
      const intent = createBot(level, options(3)).choose(input);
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
        createBot(level, options(9)).choose(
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
        { p1: createBot(level, options(5)), p2: createBot("normal", options(6)) },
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
  }, 120_000);

  it("plays whole matches to the end at the levels that do not search, deterministically", () => {
    const play = (level: BotLevel) =>
      playMatch(
        duelConfigF2(3),
        DECK_DEFS,
        { p1: createBot(level, options(1)), p2: createBot(level, options(2)) },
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

  it("the bot seed changes the easy bot's noise but not the normal bot", () => {
    const state = createGame(config, DECK_DEFS);
    const seat = state.turn.firstPlayer;
    const input = botInput(state, seat, DECK_DEFS, { rng: botRng(1, seat, state.seq) });
    const picks = (level: BotLevel) =>
      new Set(
        Array.from({ length: 40 }, (_, seed) =>
          JSON.stringify(createBot(level, { seed }).choose(input)),
        ),
      );
    expect(picks("facil").size).toBeGreaterThan(1);
    expect(picks("normal").size).toBeLessThanOrEqual(picks("facil").size);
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
