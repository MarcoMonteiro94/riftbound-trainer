/**
 * Fumaça (#602): bot × bot em 20+ decks reais gerados do catálogo, com
 * `maxSteps`: nenhuma exceção e nenhuma partida sem terminar. Os decks são
 * legais e scriptados; cada rodada pareia dois decks do pool.
 */

import { describe, expect, it } from "vitest";
import { createBot, playMatch } from "@/lib/sim/ai";
import { catalogDeckPool, catalogMatch } from "@/lib/sim/cards";

describe("bot × bot on real catalog decks (#602)", () => {
  it("plays 24 real decks to the end without exceptions or endless matches", () => {
    const pool = catalogDeckPool(1, 24);
    expect(pool).toHaveLength(24);
    const maxSteps = 2_000;
    for (let i = 0; i < pool.length; i += 2) {
      const seed = 100 + i;
      const { config, defs } = catalogMatch(seed, pool[i]!, pool[i + 1]!);
      const result = playMatch(
        config,
        defs,
        { p1: createBot("facil", seed), p2: createBot("normal", seed) },
        { maxSteps, botSeed: seed },
      );
      expect(result.finished, `${pool[i]!.legend} vs ${pool[i + 1]!.legend}`).toBe(true);
      expect(result.steps).toBeLessThanOrEqual(maxSteps);
      expect(result.log.some((intent) => intent.type === "concede")).toBe(false);
    }
  }, 900_000);
});
