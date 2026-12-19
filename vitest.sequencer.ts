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
  "tests/unit/ai/mass-invariants.test.ts": 226.7,
  "tests/unit/ai/decision-invariant.test.ts": 199,
  "tests/unit/cards/starter-matches.test.ts": 107.6,
  "tests/unit/ai/heuristic.test.ts": 97.7,
  "tests/unit/cards/starter-coverage.test.ts": 89.2,
  "tests/unit/ai/real-decks-smoke.test.ts": 70.2,
  "tests/unit/engine/legal-intents-trusted.test.ts": 68.3,
  "tests/unit/engine/issue-650.test.ts": 37.7,
  "tests/unit/ai/bot.test.ts": 36.7,
  "tests/unit/engine/rumble-lux-match.test.ts": 35.7,
  "tests/unit/ai/issue-822-equipment-play.test.ts": 30,
  "tests/unit/ai/mcts.test.ts": 26.7,
  "tests/unit/scripts/lot-670/activated-cost-parts.test.ts": 21.6,
  "tests/unit/ai/levels.test.ts": 11.8,
  "tests/unit/ai/levels-time-real.test.ts": 9.8,
  "tests/unit/client/issue-682.test.ts": 9,
  "tests/unit/client/scenarios.test.ts": 8.7,
  "tests/unit/ai/determinize.test.ts": 6.4,
  "tests/unit/scripts/issue-358-cards.test.ts": 5.5,
  "tests/unit/scripts/lot-425/issue-425.test.ts": 5.2,
  "tests/unit/ai/issue-743-bot-rune.test.ts": 5,
  "tests/unit/app/target-mode.test.tsx": 5,
  "tests/unit/client/table-view.test.ts": 4.6,
  "tests/unit/scripts/lot-584/units-and-spells.test.ts": 4.6,
  "tests/unit/app/match-table.test.tsx": 4.1,
  "tests/unit/scripts/issue-306.test.ts": 4.1,
  "tests/unit/scripts/issue-298.test.ts": 4,
  "tests/unit/online/state-delta-944.test.ts": 12,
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
