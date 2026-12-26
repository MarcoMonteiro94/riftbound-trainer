import path from "node:path";
import type { TestSequencer, TestSpecification, Vitest } from "vitest/node";

/**
 * Sequenciador de shards do Vitest (#915).
 *
 * O `--shard` padrão ordena os arquivos pelo sha1 do caminho e fatia a lista em
 * partes iguais de contagem; com alguns testes bem mais pesados que outros
 * (bot × bot em massa, partidas completas), um shard ficava com 840s de testes
 * e outro com 334s. Aqui a distribuição usa pesos por arquivo (durações medidas
 * no CI, run 51252861121, refeitas por `pnpm ci:weights` a partir dos logs dos
 * shards) e o algoritmo LPT (maior primeiro no shard mais vazio), e cada shard
 * roda os arquivos mais pesados primeiro para não sobrar um rabo longo no fim.
 * O default cobre o custo médio de import + testes curtos.
 *
 * Ao criar um teste que passa de ~4s no CI, rode `pnpm ci:weights` com os logs
 * dos shards para manter o equilíbrio dos shards.
 */
export const DEFAULT_FILE_WEIGHT = 2;

export const FILE_WEIGHTS: Readonly<Record<string, number>> = {
  "tests/unit/online/personas-learning-1354.test.ts": 322.2,
  "tests/unit/online/persona-ruler-1365.test.ts": 275.1,
  "tests/unit/replay/table-1384.test.ts": 156.9,
  "tests/unit/ai/decision-invariant.test.ts": 149.3,
  "tests/unit/ai/mass-invariants.test.ts": 108.7,
  "tests/unit/replay/replay.test.ts": 98.9,
  "tests/unit/ai/issue-1407-repeat-matches.test.ts": 90,
  "tests/unit/ai/resolution-costs-bots.test.ts": 90,
  "tests/unit/online/personas-learning-1318.test.ts": 86.3,
  "tests/unit/cards/starter-matches.test.ts": 77.2,
  "tests/unit/ai/heuristic.test.ts": 77,
  "tests/unit/ai/issue-1418-move-matches.test.ts": 70,
  "tests/unit/tools/persona-review-1531.test.ts": 70,
  "tests/unit/engine/legal-intents-trusted.test.ts": 64.1,
  "tests/unit/ai/tournament-decks.test.ts": 58,
  "tests/unit/cards/starter-coverage.test.ts": 57.8,
  "tests/unit/replay/parts-1384.test.ts": 53,
  "tests/unit/ai/real-decks-smoke.test.ts": 49.6,
  "tests/unit/ai/match-progress-1372.test.ts": 45,
  "tests/unit/ai/positions-1522.test.ts": 43,
  "tests/unit/ai/bot.test.ts": 33.7,
  "tests/unit/replay/marks-1384.test.ts": 31.6,
  "tests/unit/engine/rumble-lux-match.test.ts": 24.7,
  "tests/unit/ai/mcts.test.ts": 22,
  "tests/unit/scripts/kill-trigger-fuzz-1422.test.ts": 20.5,
  "tests/unit/engine/issue-1374-readable.test.ts": 20.4,
  "tests/unit/online/personas-tables.test.ts": 20.2,
  "tests/unit/scripts/lot-670/activated-cost-parts.test.ts": 18,
  "tests/unit/engine/issue-1359-production.test.ts": 16.9,
  "tests/unit/engine/issue-650.test.ts": 16.7,
  "tests/unit/app/main-button-1295.test.tsx": 16.4,
  "tests/unit/engine/effect-filters-1313.test.ts": 16.4,
  "tests/unit/scripts/resolution-costs.test.ts": 16.4,
  "tests/unit/ai/issue-822-equipment-play.test.ts": 13.9,
  "tests/unit/client/scenarios.test.ts": 11.3,
  "tests/unit/engine/issue-1359-development.test.ts": 11,
  "tests/unit/auth/invites-secret-1320.test.ts": 10.6,
  "tests/unit/online/rooms-load.test.ts": 10.4,
  "tests/unit/ai/levels.test.ts": 9.9,
  "tests/unit/online/personas-pause-1356.test.ts": 9.8,
  "tests/unit/ai/fuzz-legal-intents-regressions.test.ts": 9.6,
  "tests/unit/online/personas-occupancy-1360.test.ts": 8.6,
  "tests/unit/app/replay-screen-1424.test.tsx": 8.2,
  "tests/unit/ai/value-1499.test.ts": 8,
  "tests/unit/ai/determinize.test.ts": 6.6,
  "tests/unit/online/persona-cpu-1453.test.ts": 6.6,
  "tests/unit/scripts/issue-1387.test.ts": 6,
  "tests/unit/app/shortcuts-1286.test.tsx": 5.6,
  "tests/unit/client/table-view.test.ts": 5.5,
  "tests/unit/replay/player-model-1424.test.ts": 5.1,
  "tests/unit/app/match-table.test.tsx": 4.9,
  "tests/unit/scripts/issue-358-cards.test.ts": 4.7,
  "tests/unit/ai/levels-time-real.test.ts": 4.6,
  "tests/unit/app/deck-editor.test.tsx": 4.5,
  "tests/unit/app/main-button-1294.test.tsx": 4.5,
  "tests/unit/app/stats-screen.test.tsx": 4.5,
  "tests/unit/ai/issue-743-bot-rune.test.ts": 4.4,
  "tests/unit/app/target-mode.test.tsx": 4.4,
  "tests/unit/scripts/lot-425/issue-425.test.ts": 4.4,
  "tests/unit/scripts/lot-584/units-and-spells.test.ts": 4.4,
  "tests/unit/app/play-table.test.tsx": 4.3,
};

export function fileWeight(file: string): number {
  return FILE_WEIGHTS[file] ?? DEFAULT_FILE_WEIGHT;
}

function comparePaths(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortByWeight<T extends string>(files: readonly T[]): T[] {
  return [...files].sort((a, b) => fileWeight(b) - fileWeight(a) || comparePaths(a, b));
}

export function assignShards(
  files: readonly string[],
  shard: { readonly index: number; readonly count: number },
): string[] {
  const buckets: string[][] = Array.from({ length: shard.count }, () => []);
  const loads: number[] = Array.from({ length: shard.count }, () => 0);
  const unique = [...new Set(files)];
  for (const file of sortByWeight(unique)) {
    let target = 0;
    for (let i = 1; i < shard.count; i++) {
      if (loads[i]! < loads[target]!) target = i;
    }
    buckets[target]!.push(file);
    loads[target]! += fileWeight(file);
  }
  const bucket = buckets[shard.index - 1];
  return bucket ? sortByWeight(bucket) : [];
}

export default class WeightedSequencer implements TestSequencer {
  constructor(private readonly ctx: Vitest) {}

  private key(spec: TestSpecification): string {
    const root = path.resolve(this.ctx.config.root);
    const absolute = path.resolve(root, spec.moduleId);
    return path.relative(root, absolute).split(path.sep).join("/");
  }

  async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const shard = this.ctx.config.shard;
    if (!shard) return files;
    const byKey = new Map(files.map((spec) => [this.key(spec), spec]));
    return assignShards([...byKey.keys()], shard).map((key) => byKey.get(key)!);
  }

  async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const order = new Map(
      sortByWeight(files.map((spec) => this.key(spec))).map((key, index) => [key, index]),
    );
    return [...files].sort((a, b) => order.get(this.key(a))! - order.get(this.key(b))!);
  }
}
