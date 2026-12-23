import { describe, expect, it } from "vitest";
import {
  assignShards,
  DEFAULT_FILE_WEIGHT,
  FILE_WEIGHTS,
  fileWeight,
  sortByWeight,
} from "../../../vitest.sequencer";

const SHARD = (index: number) => ({ index, count: 4 });

function shardAll(files: readonly string[], count = 4): string[][] {
  return Array.from({ length: count }, (_, i) => assignShards(files, SHARD(i + 1)));
}

describe("balanced Vitest shards (#915)", () => {
  it("puts every test file in exactly one shard", () => {
    const files = ["tests/unit/a.test.ts", "tests/unit/b.test.ts", "tests/unit/c.test.ts"];
    const shards = shardAll(files);
    expect(shards.flat().sort()).toEqual([...files].sort());
  });

  it("is deterministic and independent of the input order", () => {
    const files = [
      "tests/unit/ai/mass-invariants.test.ts",
      "tests/unit/ai/heuristic.test.ts",
      "tests/unit/cards/starter-matches.test.ts",
      "tests/unit/engine/issue-650.test.ts",
      "tests/unit/app/match-table.test.tsx",
    ];
    const forward = shardAll(files);
    const backward = shardAll([...files].reverse());
    expect(backward).toEqual(forward);
  });

  it("spreads the slow files evenly across shards", () => {
    const heavy = Object.keys(FILE_WEIGHTS).slice(0, 8);
    const files = [...heavy, ...Array.from({ length: 24 }, (_, i) => `tests/unit/x${i}.test.ts`)];
    const loads = shardAll(files).map((shard) =>
      shard.reduce((sum, file) => sum + fileWeight(file), 0),
    );
    const spread = Math.max(...loads) - Math.min(...loads);
    const heaviest = Math.max(...files.map(fileWeight));
    expect(spread).toBeLessThanOrEqual(heaviest);
    for (const file of heavy)
      expect(
        shardAll(files)
          .flat()
          .filter((f) => f === file),
      ).toHaveLength(1);
  });

  it("keeps the measured weights ordered from slowest to fastest above 4s (#1391)", () => {
    const entries = Object.entries(FILE_WEIGHTS);
    expect(entries.length).toBeGreaterThan(40);
    for (const [file, weight] of entries) expect(weight, file).toBeGreaterThan(4);
    const expected = [...entries].sort(
      (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
    );
    expect(entries).toEqual(expected);
  });

  it("falls back to the default weight for unknown files", () => {
    expect(fileWeight("tests/unit/new.test.ts")).toBe(DEFAULT_FILE_WEIGHT);
    const known = Object.keys(FILE_WEIGHTS)[0]!;
    expect(fileWeight(known)).toBe(FILE_WEIGHTS[known]);
  });

  it("sorts the heaviest files first so a shard never ends on a long tail", () => {
    const files = [
      "tests/unit/light.test.ts",
      "tests/unit/ai/mass-invariants.test.ts",
      "tests/unit/ai/heuristic.test.ts",
    ];
    const sorted = sortByWeight(files);
    expect(sorted[0]).toBe("tests/unit/ai/mass-invariants.test.ts");
    expect(sorted[1]).toBe("tests/unit/ai/heuristic.test.ts");
    expect(sorted[2]).toBe("tests/unit/light.test.ts");
  });
});
