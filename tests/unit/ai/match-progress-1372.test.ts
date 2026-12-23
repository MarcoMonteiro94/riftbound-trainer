/**
 * #1372: uma partida gerada do catálogo com `randomBot` nunca fica sem jogada
 * legal além de Concede (decisão `chooseName` sem opções: Fallen Feline, The
 * List). As cinco seeds da issue usam a mistura "crowded" (sem feitiçaria) e
 * travavam nos passos 22, 9, 56, 97 e 64; a propriedade da #1373 roda 300
 * partidas na mistura padrão "crowded-spells" em processos filhos paralelos
 * (sequencial passa de 30 s).
 */
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { playMatch, randomBot } from "@/lib/sim/ai";
import { randomMatch } from "../engine/fixtures/random-match";
import { PROGRESS_MATCHES, type ProgressSummary } from "./support/match-progress";

const DEAD_SEEDS: readonly [number, string, string][] = [
  [27, "Garen - Might of Demacia", "Ambessa - Matriarch of War"],
  [33, "Viktor - Herald of the Arcane", "Kai'Sa - Daughter of the Void"],
  [47, "Miss Fortune - Bounty Hunter", "Leona - Radiant Dawn"],
  [48, "Annie - Dark Child", "Garen - Might of Demacia"],
  [73, "Annie - Dark Child", "Garen - Might of Demacia"],
];

const WORKER = path.join(
  process.cwd(),
  "tests",
  "unit",
  "ai",
  "support",
  "match-progress-worker.ts",
);
const TSX = path.join(process.cwd(), "node_modules", ".bin", "tsx");

function runWorker(start: number, count: number): Promise<ProgressSummary> {
  return new Promise((resolve, reject) => {
    const child = spawn(TSX, [WORKER, String(start), String(count)], {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      try {
        resolve(JSON.parse(stdout) as ProgressSummary);
      } catch {
        reject(
          new Error(
            `match progress worker exited ${String(code)} without a summary\n${stderr || stdout}`,
          ),
        );
      }
    });
  });
}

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

  it(`runs ${PROGRESS_MATCHES} matches across child processes without a dead end`, async () => {
    const parallel = Math.max(
      2,
      Math.min(4, (os.availableParallelism?.() ?? os.cpus().length) - 1),
    );
    const base = Math.floor(PROGRESS_MATCHES / parallel);
    let extra = PROGRESS_MATCHES % parallel;
    let next = 1;
    const slices: [number, number][] = [];
    for (let i = 0; i < parallel; i++) {
      const count = base + (extra > 0 ? 1 : 0);
      if (extra > 0) extra -= 1;
      slices.push([next, count]);
      next += count;
    }
    const summaries = await Promise.all(slices.map(([start, count]) => runWorker(start, count)));
    const failures = summaries.flatMap((summary) => summary.failures);
    expect(failures, JSON.stringify(failures.slice(0, 5), null, 2)).toEqual([]);
    expect(summaries.reduce((total, summary) => total + summary.checked, 0)).toBe(PROGRESS_MATCHES);
    expect(summaries.every((summary) => summary.steps > 0)).toBe(true);
  }, 600_000);
});
