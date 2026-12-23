/**
 * Refaz a tabela FILE_WEIGHTS do sequenciador do Vitest a partir dos logs dos
 * shards do job `test` do CI (#1391).
 *
 * Uso: pnpm ci:weights <log do shard 1> <log do shard 2> ... [--stdout]
 *
 * O log pode vir cru do `gh api .../jobs/<id>/logs` (com códigos ANSI) ou já
 * limpo. Para cada arquivo vale o maior tempo medido entre os shards, em
 * segundos, e só entram arquivos acima de 4 s; o resto usa DEFAULT_FILE_WEIGHT.
 * Testes que abrem processos filhos contam o tempo de parede vezes o número de
 * processos (hoje nenhum teste unitário abre processo filho).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const MIN_WEIGHT_MS = 4_000;
export const WEIGHTS_FILE = "vitest.sequencer.ts";

/** Teste com N processos filhos conta o tempo medido vezes N (hoje nenhum usa). */
export const CHILD_PROCESSES: Readonly<Record<string, number>> = {};

const ANSI = /\u001b\[[0-9;]*m/g;
const VITEST_FILE = /[✓×] ((?:tests|src)\/\S+\.test\.tsx?) \(([^)]*)\) (\d+)ms/;

export interface WeightEntry {
  readonly file: string;
  readonly weight: number;
}

export function stripAnsi(text: string): string {
  return text.replace(ANSI, "");
}

export function parseLogLines(text: string): Map<string, number> {
  const durations = new Map<string, number>();
  for (const line of stripAnsi(text).split(/\r?\n/)) {
    const match = VITEST_FILE.exec(line);
    if (!match) continue;
    const file = match[1]!;
    const ms = Number(match[3]);
    if (ms > (durations.get(file) ?? 0)) durations.set(file, ms);
  }
  return durations;
}

export function measureLogs(logs: readonly string[]): Map<string, number> {
  const durations = new Map<string, number>();
  for (const log of logs) {
    for (const [file, ms] of parseLogLines(log)) {
      if (ms > (durations.get(file) ?? 0)) durations.set(file, ms);
    }
  }
  return durations;
}

export function weightEntries(
  measurements: ReadonlyMap<string, number>,
  minMs = MIN_WEIGHT_MS,
  processes: Readonly<Record<string, number>> = CHILD_PROCESSES,
): WeightEntry[] {
  return [...measurements]
    .map(([file, ms]) => ({ file, ms: ms * (processes[file] ?? 1) }))
    .filter(({ ms }) => ms > minMs)
    .map(({ file, ms }) => ({ file, weight: Math.round(ms / 100) / 10 }))
    .sort((a, b) => b.weight - a.weight || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

export function formatFileWeights(entries: readonly WeightEntry[]): string {
  return entries.map((entry) => `  ${JSON.stringify(entry.file)}: ${entry.weight},`).join("\n");
}

export function replaceFileWeights(source: string, entries: readonly WeightEntry[]): string {
  const table = formatFileWeights(entries);
  const block = ["export const FILE_WEIGHTS: Readonly<Record<string, number>> = {", table, "};"]
    .filter((line, index) => line !== "" || index !== 1)
    .join("\n");
  const next = source.replace(
    /export const FILE_WEIGHTS: Readonly<Record<string, number>> = \{[\s\S]*?\n\};/,
    block,
  );
  if (next === source && !source.includes(block)) {
    throw new Error("FILE_WEIGHTS table not found in " + WEIGHTS_FILE);
  }
  return next;
}

function main(argv: readonly string[]): void {
  const stdout = argv.includes("--stdout");
  const files = argv.filter((arg) => !arg.startsWith("--"));
  if (files.length === 0) {
    throw new Error("usage: tsx scripts/ci/vitest-weights.ts <log>... [--stdout]");
  }
  const measurements = measureLogs(files.map((file) => readFileSync(file, "utf8")));
  const entries = weightEntries(measurements);
  if (stdout) {
    process.stdout.write(`${formatFileWeights(entries)}\n`);
    return;
  }
  const target = path.resolve(process.cwd(), WEIGHTS_FILE);
  const source = readFileSync(target, "utf8");
  writeFileSync(target, replaceFileWeights(source, entries));
  const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
  console.log(
    `${entries.length} arquivos acima de ${MIN_WEIGHT_MS / 1000}s, ` +
      `${total.toFixed(1)}s medidos; ${WEIGHTS_FILE} atualizado.`,
  );
}

if (process.argv[1]?.endsWith("vitest-weights.ts") === true) {
  main(process.argv.slice(2));
}
