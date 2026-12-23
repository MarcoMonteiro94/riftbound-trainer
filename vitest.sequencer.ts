import path from "node:path";
import type { TestSequencer, TestSpecification, Vitest } from "vitest/node";

/**
 * Sequenciador de shards do Vitest (#915).
 *
 * O `--shard` padrão ordena os arquivos pelo sha1 do caminho e fatia a lista em
 * partes iguais de contagem; com alguns testes bem mais pesados que outros
 * (bot × bot em massa, partidas completas), um shard ficava com 840s de testes
 * e outro com 334s. Aqui a distribuição usa pesos por arquivo (durações medidas
 * no CI, run 50480277760) e o algoritmo LPT (maior primeiro no shard mais
 * vazio), e cada shard roda os arquivos mais pesados primeiro para não sobrar
 * um rabo longo no fim. O default cobre o custo médio de import + testes curtos.
 *
 * Ao criar um teste que passa de ~4s no CI, coloque a duração medida aqui para
 * manter o equilíbrio dos shards.
 */
export const DEFAULT_FILE_WEIGHT = 2;

export const FILE_WEIGHTS: Readonly<Record<string, number>> = {
  "tests/unit/ai/decision-invariant.test.ts": 229.1,
  "tests/unit/ai/resolution-costs-bots.test.ts": 90,
  "tests/unit/scripts/resolution-costs.test.ts": 16,
  "tests/unit/online/personas-learning-1354.test.ts": 200,
  "tests/unit/ai/match-progress-1372.test.ts": 45.0,
  "tests/unit/ai/mass-invariants.test.ts": 164.3,
  "tests/unit/online/persona-ruler-1365.test.ts": 60,
  "tests/unit/cards/starter-coverage.test.ts": 93.9,
  "tests/unit/cards/starter-matches.test.ts": 75.2,
  "tests/unit/ai/tournament-decks.test.ts": 69.0,
  "tests/unit/ai/real-decks-smoke.test.ts": 58.3,
  "tests/unit/ai/heuristic.test.ts": 53.3,
  "tests/unit/engine/legal-intents-trusted.test.ts": 39.9,
  "tests/unit/engine/rumble-lux-match.test.ts": 34.7,
  "tests/unit/engine/issue-650.test.ts": 28.6,
  "tests/unit/ai/bot.test.ts": 28.3,
  "tests/unit/ai/issue-822-equipment-play.test.ts": 18.9,
  "tests/unit/ai/mcts.test.ts": 16.6,
  "tests/unit/scripts/lot-670/activated-cost-parts.test.ts": 15.4,
  "tests/unit/ai/fuzz-legal-intents-regressions.test.ts": 13.2,
  "tests/unit/engine/issue-1374-readable.test.ts": 10.7,
  "tests/unit/engine/issue-1359-production.test.ts": 8.3,
  "tests/unit/ai/levels.test.ts": 7.3,
  "tests/unit/client/scenarios.test.ts": 6.2,
  "tests/unit/ai/levels-time-real.test.ts": 5.9,
  "tests/unit/engine/issue-1359-development.test.ts": 5.5,
  "tests/unit/online/rooms-load.test.ts": 5.0,
  "tests/unit/client/issue-682.test.ts": 4.5,
  "tests/unit/ai/determinize.test.ts": 4.1,
  "tests/unit/ai/issue-743-bot-rune.test.ts": 3.8,
  "tests/unit/client/auto-resolve.test.ts": 3.2,
  "tests/unit/scripts/issue-358-cards.test.ts": 3.2,
  "tests/unit/app/target-mode.test.tsx": 3.1,
  "tests/unit/scripts/lot-425/issue-425.test.ts": 3.1,
  "tests/unit/online/practice-undo.test.ts": 3.0,
  "tests/unit/scripts/issue-707-equipment-text.test.ts": 3.0,
  "tests/unit/client/online-controller.test.ts": 2.9,
  "tests/unit/client/table-view.test.ts": 2.9,
  "tests/unit/app/match-table.test.tsx": 2.8,
  "tests/unit/app/play-table.test.tsx": 2.8,
  "tests/unit/online/state-delta-944.test.ts": 2.8,
  "tests/unit/scripts/lot-584/units-and-spells.test.ts": 2.8,
  "tests/unit/client/practice-bot.test.ts": 2.7,
  "tests/unit/scripts/lot-412/issue-412.test.ts": 2.6,
  "tests/unit/scripts/lot-555/chaos.test.ts": 2.6,
  "tests/unit/app/deck-editor.test.tsx": 2.3,
  "tests/unit/scripts/issue-306.test.ts": 2.3,
  "tests/unit/scripts/lot-307/issue-307.test.ts": 2.3,
  "tests/unit/app/online-table.test.tsx": 2.2,
  "tests/unit/online/timeouts.test.ts": 2.2,
  "tests/unit/client/issue-669-log.test.ts": 2.1,
  "tests/unit/scripts/issue-617/legends-survey.test.ts": 2.1,
  "tests/unit/scripts/issue-298.test.ts": 2.0,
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
