import { describe, expect, it } from "vitest";
import { playMatch, randomBot, type Bot } from "@/lib/sim/ai";
import { getCardCatalog } from "@/lib/sim/cards";
import { applyIntent, createGame, DEFAULT_RULES, hashState } from "@/lib/sim/engine";
import type { GameState, IntentInput } from "@/lib/sim/engine";
import {
  createMatchReplay,
  deckListsFromConfig,
  loadReplayTimeline,
  matchReplaySchema,
  replayDefinitions,
  replayPlayerName,
} from "@/lib/sim/replay";
import { randomMatch } from "../engine/fixtures/random-match";

const LEGENDS = ["Annie - Dark Child", "Garen - Might of Demacia"] as const;

/** Não move unidades: sem pontos, a partida vai longe (medida de 400 jogadas). */
const turtleBot: Bot = {
  name: "turtle",
  choose(input) {
    const legal = input.legal.filter((intent) => intent.type !== "standardMove");
    return randomBot.choose({ ...input, legal });
  },
};

async function generate(seed: number, bot: Bot = randomBot) {
  const { config, defs } = randomMatch(LEGENDS, seed);
  const bots = { p1: bot, p2: bot };
  const match = playMatch(config, defs, bots, { maxSteps: 3000, botSeed: seed });
  const replay = await createMatchReplay({
    config,
    defs,
    players: { p1: "Marco", p2: "Rival" },
    deckLists: deckListsFromConfig(config, defs),
    intents: match.log,
    engineVersion: "test",
  });
  return { config, defs, replay, log: match.log };
}

/** Os estados de refazer do início, um por passo. */
function fromScratch(game: Awaited<ReturnType<typeof generate>>): string[] {
  let state: GameState = createGame(game.config, game.defs, DEFAULT_RULES);
  const hashes = [hashState(state)];
  for (const intent of game.log as readonly IntentInput[]) {
    state = applyIntent(state, intent, game.defs, DEFAULT_RULES).state;
    hashes.push(hashState(state));
  }
  return hashes;
}

describe("replay timeline (#1364)", () => {
  it("reaches the same state at any step, in any order, over 24 generated matches", async () => {
    for (let seed = 1; seed <= 24; seed += 1) {
      const game = await generate(seed);
      const hashes = fromScratch(game);
      // Definições refeitas só a partir da configuração gravada.
      const timeline = loadReplayTimeline(matchReplaySchema.parse(game.replay), { viewer: "p1" });

      expect(timeline.status, `seed ${seed}`).toBe("ok");
      expect(timeline.steps).toHaveLength(hashes.length);
      const last = hashes.length - 1;
      for (const step of [0, 1, 9, 10, 11, 25, last, last - 1, Math.floor(last / 2), 3, 0]) {
        if (step < 0 || step > last) continue;
        expect(hashState(timeline.stateAt(step)), `seed ${seed} step ${step}`).toBe(hashes[step]);
      }
    }
  }, 120_000);

  it("describes steps and marks", async () => {
    const game = await generate(3);
    const timeline = loadReplayTimeline(game.replay, { viewer: "p1" });
    expect(timeline.steps[0]).toMatchObject({ index: 0, seat: null, type: "start" });
    expect(timeline.steps[1]!.seat).toMatch(/^p[12]$/);
    expect(timeline.steps.flatMap((step) => step.lines.map((line) => line.text))).toContainEqual(
      expect.stringContaining("Turn 1"),
    );
    const kinds = new Set(timeline.marks.map((mark) => mark.kind));
    expect(kinds).toContain("turn");
    expect(kinds).toContain("end");
    expect(timeline.steps.at(-1)!.score).toEqual({
      p1: expect.any(Number),
      p2: expect.any(Number),
    });
    expect(() => timeline.stateAt(timeline.steps.length)).toThrow(RangeError);
  });

  it("names the players in the steps, never Player 1 or Player 2", async () => {
    const game = await generate(3);
    for (const spectator of [false, true]) {
      const timeline = loadReplayTimeline(game.replay, { viewer: "p1", spectator });
      const text = timeline.steps.flatMap((step) => step.lines.map((line) => line.text)).join("\n");
      expect(text).toContain("Rival");
      expect(text).not.toMatch(/Player [12]|Opponent/);
      expect(text.includes("Marco")).toBe(spectator);
      if (spectator) expect(text).not.toMatch(/\bYou\b|\byou\b/);
      expect(new Set(timeline.steps.slice(1).map((step) => step.player))).toEqual(
        new Set(["Marco", "Rival"]),
      );
    }
    expect(replayPlayerName("Player 2")).toBe("Player");
    expect(replayPlayerName("a@b.co")).toBe("Player");
    expect(replayPlayerName(" Ana ")).toBe("Ana");
  });

  it("answers outdated with the last checked step when a later result differs", async () => {
    const game = await generate(5);
    expect(game.log.length).toBeGreaterThan(75);
    const replay = {
      ...game.replay,
      finalHash: "0000000000000000",
      checkpoints: game.replay.checkpoints.map((point) =>
        point.step >= 75 ? { ...point, hash: "0000000000000000" } : point,
      ),
    };
    const timeline = loadReplayTimeline(replay, { viewer: "p1" });
    expect(timeline.status).toBe("outdated");
    expect(timeline.lastReliableStep).toBe(50);
    expect(timeline.steps).toHaveLength(51);
    expect(() => timeline.stateAt(51)).toThrow(RangeError);
    expect(timeline.marks.every((mark) => mark.step <= 50)).toBe(true);
  });

  it("answers outdated when only the final hash differs, or a move is refused", async () => {
    const game = await generate(5);
    const changed = loadReplayTimeline(
      { ...game.replay, finalHash: "0000000000000000" },
      { viewer: "p1" },
    );
    expect(changed.status).toBe("outdated");
    expect(changed.lastReliableStep).toBe(
      Math.floor(game.log.length / 25) * 25 === game.log.length
        ? game.log.length
        : game.replay.checkpoints.at(-1)!.step,
    );

    const intents = [...game.replay.intents];
    intents[30] = { type: "endTurn", seat: intents[30]!.seat === "p1" ? "p2" : "p1" };
    const refused = loadReplayTimeline({ ...game.replay, intents }, { viewer: "p1" });
    expect(refused.status).toBe("outdated");
    expect(refused.lastReliableStep).toBe(25);
  });

  it("jumps to any step of a 400-move match in under 100 ms once loaded", async () => {
    // Seed fixa de uma partida longa; a asserção confere o tamanho.
    const game = await generate(3, turtleBot);
    expect(game.log.length).toBeGreaterThanOrEqual(400);
    const loadStart = performance.now();
    const timeline = loadReplayTimeline(game.replay, { viewer: "p1" });
    const loaded = performance.now() - loadStart;
    let worst = 0;
    for (let step = 9; step < timeline.steps.length; step += 10) {
      // The fastest of 3 calls per jump ignores an isolated pause on the machine.
      const times: number[] = [];
      for (let run = 0; run < 3; run++) {
        const start = performance.now();
        timeline.stateAt(step);
        times.push(performance.now() - start);
      }
      worst = Math.max(worst, Math.min(...times));
    }
    const bytes = JSON.stringify(game.replay).length;
    console.log(
      `replay: ${game.log.length} moves, load ${loaded.toFixed(0)} ms, worst jump ${worst.toFixed(1)} ms, ${bytes} bytes`,
    );
    expect(worst).toBeLessThan(100);
  }, 120_000);

  it("shows nothing when a card left the catalog", async () => {
    const game = await generate(5);
    const defs = replayDefinitions(game.config, getCardCatalog().slice(0, 0));
    const timeline = loadReplayTimeline(game.replay, { viewer: "p1", defs });
    expect(timeline).toMatchObject({ status: "outdated", lastReliableStep: null, steps: [] });
    expect(() => timeline.stateAt(0)).toThrow(RangeError);
  });
});
