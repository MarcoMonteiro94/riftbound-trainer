/**
 * #1372: uma partida gerada do catálogo com o bot aleatório nunca fica sem
 * jogada legal além de Concede (decisão `chooseName` sem opções: Fallen
 * Feline, The List). As cinco seeds da issue usam a mistura "crowded" (sem
 * feitiçaria) e travavam nos passos 22, 9, 56, 97 e 64; a propriedade da #1373
 * roda partidas inteiras em sequência, com 20 seeds curadas no CI e
 * `PROGRESS_MATCHES=300` à mão.
 */
import { describe, expect, it } from "vitest";
import { playMatch, randomBot } from "@/lib/sim/ai";
import { randomMatch } from "../engine/fixtures/random-match";
import { checkMatchProgress, progressMatchCount, progressSeeds } from "./support/match-progress";

const DEAD_SEEDS: readonly [number, string, string][] = [
  [27, "Garen - Might of Demacia", "Ambessa - Matriarch of War"],
  [33, "Viktor - Herald of the Arcane", "Kai'Sa - Daughter of the Void"],
  [47, "Miss Fortune - Bounty Hunter", "Leona - Radiant Dawn"],
  [48, "Annie - Dark Child", "Garen - Might of Demacia"],
  [73, "Annie - Dark Child", "Garen - Might of Demacia"],
];

describe("a generated match always keeps a legal move besides concede (#1372)", () => {
  it.each(DEAD_SEEDS)(
    "seed %i (%s x %s) finishes with randomBot on both seats",
    (seed, first, second) => {
      const { config, defs } = randomMatch([first, second], seed, undefined, "crowded");
      expect(
        Object.values(defs).some((def) => def.type === "spell"),
        `seed ${seed} definitions have no spell`,
      ).toBe(false);
      const result = playMatch(
        config,
        defs,
        { p1: randomBot, p2: randomBot },
        { maxSteps: 3_000, botSeed: seed },
      );
      expect(result.finished, `seed ${seed}`).toBe(true);
    },
    120_000,
  );

  it("checks the property sequentially to the end and covers chooseName", () => {
    const seeds = progressSeeds(progressMatchCount());
    const summary = checkMatchProgress(seeds);
    expect(summary.checked).toBe(seeds.length);
    expect(summary.failures, JSON.stringify(summary.failures.slice(0, 5), null, 2)).toEqual([]);
    expect(summary.finished, "every match must run to the end").toBe(seeds.length);
    expect(summary.steps).toBeGreaterThan(0);
    expect(
      summary.chooseNameMatches,
      `pick new seeds with PROGRESS_MATCHES=300 if the catalog changed (${summary.chooseNameMatches} chooseName matches)`,
    ).toBeGreaterThanOrEqual(5);
  }, 300_000);
});
