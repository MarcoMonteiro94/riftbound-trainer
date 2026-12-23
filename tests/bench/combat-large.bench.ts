/**
 * Benchmark do combate grande e da partida Rumble × Lux (#599): `pnpm bench:combat`.
 * Mede `legalIntents` e `applyIntent` num combate de 8 contra 9 unidades e a
 * partida inteira com o bot heurístico (meta: < 15 s).
 */

import { describe, test } from "vitest";
import { heuristicBot, playMatch } from "@/lib/sim/ai";
import { randomMatch } from "../unit/engine/fixtures/random-match";

describe("Rumble × Lux", () => {
  for (const seed of [1, 3]) {
    test(`partida inteira, seed ${seed}`, async ({ bench }) => {
      const { config, defs } = randomMatch(
        ["Rumble - Mechanized Menace", "Lux - Light of Demacia"],
        seed,
        undefined,
        "crowded",
      );
      const result = await bench.compare(
        bench("playMatch", () => {
          playMatch(
            config,
            defs,
            { p1: heuristicBot, p2: heuristicBot },
            { maxSteps: 2_000, botSeed: 5 },
          );
        }),
      );
      const mean = result.get("playMatch").latency.mean;
      console.log(`seed ${seed}: ${mean.toFixed(0)} ms por partida`);
    }, 300_000);
  }
});
