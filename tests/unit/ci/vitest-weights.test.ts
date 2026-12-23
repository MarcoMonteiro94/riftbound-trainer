import { describe, expect, it } from "vitest";
import {
  formatFileWeights,
  measureLogs,
  parseLogLines,
  replaceFileWeights,
  weightEntries,
} from "../../../scripts/ci/vitest-weights";

const line = (file: string, ms: number, tests = "1 test") =>
  `2026-12-23T05:11:48.4531060Z \u001b[32m✓\u001b[39m ${file} \u001b[2m(${tests})\u001b[22m \u001b[33m${ms}\u001b[2mms\u001b[22m`;

describe("Vitest shard weights script (#1391)", () => {
  it("reads the per-file duration from colored CI logs and keeps the max across shards", () => {
    const log = [
      "2026-12-23T05:10:28.9255948Z Current runner version: '2.338.2'",
      line("tests/unit/replay/replay.test.ts", 98911, "3 tests"),
      line("tests/unit/ai/heuristic.test.ts", 77024),
      line("src/lib/sim/ai/levels-tactics.test.ts", 786),
      "2026-12-23T05:12:16.1197231Z stdout | tests/unit/ai/heuristic.test.ts > x > y",
      line("tests/unit/ai/heuristic.test.ts", 12000),
    ].join("\n");
    const parsed = parseLogLines(log);
    expect(parsed.get("tests/unit/replay/replay.test.ts")).toBe(98911);
    expect(parsed.get("tests/unit/ai/heuristic.test.ts")).toBe(77024);
    expect(parsed.get("src/lib/sim/ai/levels-tactics.test.ts")).toBe(786);
    expect(parsed.size).toBe(3);

    const merged = measureLogs([log, line("tests/unit/ai/heuristic.test.ts", 88000)]);
    expect(merged.get("tests/unit/ai/heuristic.test.ts")).toBe(88000);
  });

  it("weighs only files over 4 s, in measured seconds from slowest to fastest", () => {
    const measurements = new Map([
      ["tests/unit/slow.test.ts", 156_900],
      ["tests/unit/fast.test.ts", 3_999],
      ["tests/unit/edge.test.ts", 4_000],
      ["tests/unit/mid.test.ts", 4_300],
      ["tests/unit/int.test.ts", 60_000],
    ]);
    const entries = weightEntries(measurements);
    expect(entries).toEqual([
      { file: "tests/unit/slow.test.ts", weight: 156.9 },
      { file: "tests/unit/int.test.ts", weight: 60 },
      { file: "tests/unit/mid.test.ts", weight: 4.3 },
    ]);
    expect(formatFileWeights(entries).split("\n")).toEqual([
      '  "tests/unit/slow.test.ts": 156.9,',
      '  "tests/unit/int.test.ts": 60,',
      '  "tests/unit/mid.test.ts": 4.3,',
    ]);
  });

  it("counts the measured time times the number of child processes", () => {
    const measurements = new Map([["tests/unit/fork.test.ts", 3_000]]);
    expect(weightEntries(measurements)).toEqual([]);
    expect(weightEntries(measurements, 4_000, { "tests/unit/fork.test.ts": 3 })).toEqual([
      { file: "tests/unit/fork.test.ts", weight: 9 },
    ]);
  });

  it("rewrites only the FILE_WEIGHTS table and keeps the rest of the sequencer", () => {
    const source = [
      "export const DEFAULT_FILE_WEIGHT = 2;",
      "",
      "export const FILE_WEIGHTS: Readonly<Record<string, number>> = {",
      '  "tests/unit/old.test.ts": 99,',
      "};",
      "",
      "export function fileWeight(file: string): number {",
    ].join("\n");
    const next = replaceFileWeights(source, [
      { file: "tests/unit/b.test.ts", weight: 12.3 },
      { file: "tests/unit/a.test.ts", weight: 4.3 },
    ]);
    expect(next).toContain(
      [
        "export const FILE_WEIGHTS: Readonly<Record<string, number>> = {",
        '  "tests/unit/b.test.ts": 12.3,',
        '  "tests/unit/a.test.ts": 4.3,',
        "};",
      ].join("\n"),
    );
    expect(next).not.toContain("tests/unit/old.test.ts");
    expect(next).toContain("export function fileWeight(file: string): number {");
    expect(replaceFileWeights(next, [])).toContain(
      "export const FILE_WEIGHTS: Readonly<Record<string, number>> = {\n};",
    );
  });
});
