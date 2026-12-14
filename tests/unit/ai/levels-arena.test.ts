/**
 * Critério de força dos níveis (#130): em 50 partidas por par (seeds fixas,
 * assentos alternados, decks sintéticos), cada nível vence o anterior em pelo
 * menos 55%; o "difícil" joga em menos de 1 s por jogada.
 *
 * É lento (MCTS steppa o engine; #126 traz o caminho rápido de `legalIntents`).
 * Só roda com `LEVELS_ARENA=1`:
 *
 *   LEVELS_ARENA=1 pnpm exec vitest run tests/unit/ai/levels-arena.test.ts
 *
 * Ajuste: `LEVELS_ARENA_GAMES` (50).
 */

import { describe, expect, it } from "vitest";
import {
  BOT_LEVELS,
  createBot,
  playMatch,
  poolFromConfig,
  type Bot,
  type BotLevel,
} from "@/lib/sim/ai";
import { DECK_DEFS, duelConfigF2 } from "@/lib/sim/client/fixtures/decks";

const games = Number(process.env.LEVELS_ARENA_GAMES ?? 50);
const maxSteps = 2_000;
const enabled = process.env.LEVELS_ARENA === "1";

/** Tempo por jogada: o relógio é do teste, o bot é puro. */
function timed(bot: Bot, clock: { ms: number; moves: number }): Bot {
  return {
    name: bot.name,
    choose(input) {
      const start = performance.now();
      const intent = bot.choose(input);
      clock.ms += performance.now() - start;
      clock.moves++;
      return intent;
    },
  };
}

function duel(stronger: BotLevel, weaker: BotLevel) {
  const clocks = { stronger: { ms: 0, moves: 0 }, weaker: { ms: 0, moves: 0 } };
  let wins = 0;
  for (let seed = 1; seed <= games; seed++) {
    const config = duelConfigF2(seed);
    const make = (level: BotLevel, clock: { ms: number; moves: number }) =>
      timed(createBot(level, { seed, pool: poolFromConfig(config), defs: DECK_DEFS }), clock);
    const seat = seed % 2 === 1 ? "p1" : "p2";
    const a = make(stronger, clocks.stronger);
    const b = make(weaker, clocks.weaker);
    const bots = seat === "p1" ? { p1: a, p2: b } : { p1: b, p2: a };
    const result = playMatch(config, DECK_DEFS, bots, { maxSteps, botSeed: 12 });
    expect(result.finished, `seed ${seed}`).toBe(true);
    expect(result.log.some((intent) => intent.type === "concede")).toBe(false);
    if (result.winner === seat) wins++;
  }
  const perMove = (c: { ms: number; moves: number }) => c.ms / Math.max(1, c.moves);
  console.log(
    `${stronger} vs ${weaker}: ${wins}/${games} (${((wins / games) * 100).toFixed(0)}%); ` +
      `ms/move ${stronger} ${perMove(clocks.stronger).toFixed(1)}, ${weaker} ${perMove(clocks.weaker).toFixed(1)}`,
  );
  return { rate: wins / games, strongerMs: perMove(clocks.stronger) };
}

describe.skipIf(!enabled)("difficulty levels", () => {
  for (let i = 1; i < BOT_LEVELS.length; i++) {
    const stronger = BOT_LEVELS[i]!;
    const weaker = BOT_LEVELS[i - 1]!;
    it(
      `${stronger} beats ${weaker} in at least 55% of ${games} matches`,
      () => {
        const { rate, strongerMs } = duel(stronger, weaker);
        expect(rate).toBeGreaterThanOrEqual(0.55);
        if (stronger === "dificil") expect(strongerMs).toBeLessThan(1_000);
      },
      24 * 60 * 60 * 1000,
    );
  }
});
