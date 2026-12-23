/**
 * Aprendizado das personas (#1318, #1354), só no modo rápido: cada persona
 * testa variações de 1 ou 2 pesos contra a versão atual, descarta sem jogar as
 * que quase não mudam escolhas e só aceita as que vencem com folga os pares em
 * que o resultado difere, nas seeds de ajuste e de novo em seeds de
 * confirmação (`src/server/online/personas/learning.ts`). O servidor online
 * nunca roda isto.
 *
 * Uso:
 *   pnpm personas:learn -- --rounds=4 --state=/tmp/learn --out=report.json
 *   pnpm personas:learn -- --personas=kuroz7,TempoBlade --shard=0/3 --max-minutes=35 --state=/tmp/learn
 *   pnpm personas:learn -- --state=/tmp/learn --replay-only --out=report.json
 *   pnpm personas:learn -- --store=postgres --apply --database-url=postgresql://...
 *   pnpm personas:learn -- --store=postgres --history=kuroz7
 *   pnpm personas:learn -- --store=postgres --rollback=kuroz7
 *   pnpm personas:learn -- --style-check=200
 *
 * `--state=<dir>` guarda cada partida jogada (JSONL), então um lote
 * interrompido (ou fatiado em vários processos) é retomado sem repetir nada;
 * `--replay-only` remonta o relatório só com o que está guardado. Sem
 * `--apply` nada é gravado, e com ele a amostra não pode ser menor que 200 + 200. `--store=postgres` usa `DATABASE_URL` (ou
 * `--database-url`); fora de loopback exige `--allow-production` (produção só
 * com o OK do Marco). Trabalho pesado: `nice -n 10` e no máximo 3 processos no
 * PC compartilhado. `--style-check=N` compara o turno do primeiro ataque de
 * rusher e saver no mesmo deck em N seeds. Nunca com `NODE_ENV=production` (o
 * build de produção do Immer muda o jogo no tsx, #1359).
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { parseArgs } from "node:util";
import { assertDatabaseTarget } from "@/lib/db/target-guard";
import { MemoryOnlineStore, type OnlineStore } from "@/lib/sim/online";
import { baselineWeights, findPersona, PERSONAS, type Persona } from "@/server/online/personas";
import {
  compareAttackTurns,
  describeChanges,
  firstAttackTurn,
  learnPersona,
  type LearningCache,
  type LearningGameResult,
  type LearningGameSpec,
  type ScreenFunction,
  type ScreenResult,
  type VariationResult,
} from "@/server/online/personas/learning";
import { PERSONA_PLANNER_BUDGET } from "@/server/online/personas/planner-player";
import {
  currentVersion,
  nextVersion,
  rollbackVersion,
  type PersonaVersion,
} from "@/server/online/personas/versions";
import { createPostgresOnlineStore } from "@/server/online/postgres-store";

/** 200 pares: com 15% de pares diferentes chega ao mínimo de 30. */
export const DEFAULT_TUNE_GAMES = 400;
export const DEFAULT_CONFIRM_GAMES = 400;
export const APPLY_MIN_GAMES = 200;

export interface PersonaLearnOptions {
  readonly personas: readonly Persona[];
  readonly rounds: number;
  readonly firstRound: number;
  readonly tuneGames: number;
  readonly confirmGames: number;
  readonly seed: number;
  readonly budget: number;
  readonly stateDir: string | undefined;
  readonly shard: { readonly index: number; readonly count: number };
  readonly maxMinutes: number | undefined;
  readonly replayOnly: boolean;
  readonly store: "memory" | "postgres";
  readonly databaseUrl: string | undefined;
  readonly allowProduction: boolean;
  readonly apply: boolean;
  readonly out: string | undefined;
  readonly history: Persona | undefined;
  readonly rollback: Persona | undefined;
  readonly styleCheck: number | undefined;
}

function wholeNumber(raw: string, name: string, min: number): number {
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min) {
    throw new Error(`${name} must be an integer >= ${min}, got "${raw}"`);
  }
  return value;
}

function personaById(id: string): Persona {
  const persona = findPersona(id);
  if (persona === undefined) throw new Error(`Unknown persona "${id}"`);
  return persona;
}

export function parsePersonaLearnArgs(argv: readonly string[]): PersonaLearnOptions {
  const { values } = parseArgs({
    args: argv[0] === "--" ? argv.slice(1) : [...argv],
    options: {
      personas: { type: "string" },
      rounds: { type: "string", default: "4" },
      "first-round": { type: "string", default: "0" },
      "tune-games": { type: "string", default: String(DEFAULT_TUNE_GAMES) },
      "confirm-games": { type: "string", default: String(DEFAULT_CONFIRM_GAMES) },
      seed: { type: "string", default: "1" },
      budget: { type: "string", default: String(PERSONA_PLANNER_BUDGET) },
      state: { type: "string" },
      shard: { type: "string", default: "0/1" },
      "max-minutes": { type: "string" },
      "replay-only": { type: "boolean", default: false },
      store: { type: "string", default: "memory" },
      "database-url": { type: "string" },
      "allow-production": { type: "boolean", default: false },
      apply: { type: "boolean", default: false },
      out: { type: "string" },
      history: { type: "string" },
      rollback: { type: "string" },
      "style-check": { type: "string" },
    },
  });
  if (values.store !== "memory" && values.store !== "postgres") {
    throw new Error(`--store must be memory or postgres, got "${values.store}"`);
  }
  const shard = /^(\d+)\/(\d+)$/.exec(values.shard);
  if (shard === null || Number(shard[2]) < 1 || Number(shard[1]) >= Number(shard[2])) {
    throw new Error(`--shard must be i/n with 0 <= i < n, got "${values.shard}"`);
  }
  if (values["replay-only"] === true && values.state === undefined) {
    throw new Error("--replay-only needs --state");
  }
  const maxMinutes = values["max-minutes"];
  if (maxMinutes !== undefined && !(Number(maxMinutes) > 0)) {
    throw new Error(`--max-minutes must be positive, got "${maxMinutes}"`);
  }
  const needsStore =
    values.apply === true || values.history !== undefined || values.rollback !== undefined;
  if (needsStore && values.store !== "postgres") {
    throw new Error("--apply, --history and --rollback need --store=postgres");
  }
  const tuneGames = wholeNumber(values["tune-games"], "--tune-games", 2);
  const confirmGames = wholeNumber(values["confirm-games"], "--confirm-games", 2);
  // Amostra pequena não vira versão.
  if (values.apply === true && (tuneGames < APPLY_MIN_GAMES || confirmGames < APPLY_MIN_GAMES)) {
    throw new Error(
      `--apply needs at least ${APPLY_MIN_GAMES} --tune-games and ${APPLY_MIN_GAMES} --confirm-games`,
    );
  }
  const seed = Number(values.seed);
  if (!Number.isSafeInteger(seed))
    throw new Error(`--seed must be an integer, got "${values.seed}"`);
  return {
    personas:
      values.personas === undefined
        ? PERSONAS
        : values.personas.split(",").map((id) => personaById(id.trim())),
    rounds: wholeNumber(values.rounds, "--rounds", 1),
    firstRound: wholeNumber(values["first-round"], "--first-round", 0),
    tuneGames,
    confirmGames,
    seed,
    budget: wholeNumber(values.budget, "--budget", 1),
    stateDir: values.state,
    shard: { index: Number(shard[1]), count: Number(shard[2]) },
    maxMinutes: maxMinutes === undefined ? undefined : Number(maxMinutes),
    replayOnly: values["replay-only"] === true,
    store: values.store,
    databaseUrl: values["database-url"] ?? process.env.DATABASE_URL,
    allowProduction: values["allow-production"] === true,
    apply: values.apply === true,
    out: values.out,
    history: values.history === undefined ? undefined : personaById(values.history),
    rollback: values.rollback === undefined ? undefined : personaById(values.rollback),
    styleCheck:
      values["style-check"] === undefined
        ? undefined
        : wholeNumber(values["style-check"], "--style-check", 1),
  };
}

export function resolvePersonaLearnDatabaseUrl(
  options: Pick<PersonaLearnOptions, "store" | "databaseUrl" | "allowProduction">,
): string | undefined {
  if (options.store !== "postgres") return undefined;
  return assertDatabaseTarget(options.databaseUrl, {
    allowProduction: options.allowProduction,
    refusalMessage:
      "Refusing to use a non-local database without --allow-production (production only with Marco's OK)",
  });
}

/**
 * Cache em memória com as partidas guardadas em `dir`: lê todos os `*.jsonl`
 * (de qualquer fatia) e acrescenta no arquivo da fatia atual.
 */
export function fileLearningCache(dir: string | undefined, shardIndex: number): LearningCache {
  const results = new Map<string, LearningGameResult>();
  const screens = new Map<string, ScreenResult>();
  const memory: LearningCache = {
    get: (key) => results.get(key),
    put: (key, value) => void results.set(key, value),
    getScreen: (key) => screens.get(key),
    putScreen: (key, value) => void screens.set(key, value),
  };
  if (dir === undefined) return memory;
  mkdirSync(dir, { recursive: true });
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".jsonl")) continue;
    for (const line of readFileSync(path.join(dir, file), "utf8").split("\n")) {
      if (line === "") continue;
      try {
        const row = JSON.parse(line) as
          { key: string; result: LearningGameResult } | { key: string; screen: ScreenResult };
        if ("screen" in row) screens.set(row.key, row.screen);
        else results.set(row.key, row.result);
      } catch {
        // Linha cortada por uma interrupção: a partida é jogada de novo.
      }
    }
  }
  const target = path.join(dir, `games-${shardIndex}.jsonl`);
  // Uma linha cortada não pode grudar na próxima.
  if (existsSync(target) && !readFileSync(target, "utf8").endsWith("\n")) {
    appendFileSync(target, "\n");
  }
  return {
    ...memory,
    put: (key, result) => {
      memory.put(key, result);
      appendFileSync(target, `${JSON.stringify({ key, result })}\n`);
    },
    putScreen: (key, screen) => {
      memory.putScreen(key, screen);
      appendFileSync(target, `${JSON.stringify({ key, screen })}\n`);
    },
  };
}

export interface PersonaLearnReportEntry {
  readonly personaId: string;
  readonly styleId: string;
  readonly deckId: string;
  readonly startVersion: number;
  readonly startWeights: PersonaVersion["weights"];
  readonly endWeights: PersonaVersion["weights"];
  readonly variations: readonly VariationResult[];
  /** Versões gravadas (só com `--apply`). */
  readonly applied: readonly number[];
}

export interface PersonaLearnReport {
  readonly issue: 1354;
  readonly rule: string;
  readonly seed: number;
  readonly budget: number;
  readonly tuneGames: number;
  readonly confirmGames: number;
  readonly totals: {
    readonly variationsTested: number;
    readonly accepted: number;
    readonly rejectedTune: number;
    readonly rejectedConfirm: number;
    readonly clearlyWorse: number;
    readonly tooFewDifferences: number;
    /** Descartadas sem jogar. */
    readonly discarded: number;
    readonly stopped: number;
    readonly gamesUsed: number;
    /** A variação mais perto de passar; `null` se nada é estimável. */
    readonly gamesMissing: number | null;
  };
  readonly personas: readonly PersonaLearnReportEntry[];
}

export interface PersonaLearnDeps {
  readonly store: OnlineStore;
  readonly cache: LearningCache;
  readonly now: () => number;
  readonly shouldStop?: () => boolean;
  /** Troca o motor de partida (testes). */
  readonly play?: (spec: LearningGameSpec) => LearningGameResult;
  /** Troca o descarte barato (testes). */
  readonly screen?: ScreenFunction;
  readonly log?: (line: string) => void;
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function learningReason(result: VariationResult): string {
  const confirm = result.confirm!;
  return (
    `learning: ${describeChanges(result.changes)}; won ${confirm.pairsWon} of ` +
    `${confirm.differingPairs} decisive new-seed pairs (95% CI low ${percent(confirm.interval.low)})`
  );
}

async function loadVersion(store: OnlineStore, persona: Persona): Promise<PersonaVersion> {
  const records = await store.listPersonaVersions?.(persona.id);
  return currentVersion(persona, records ?? []);
}

/** Uma rodada de aprendizado das personas da fatia, com o relatório. */
export async function runPersonaLearning(
  options: PersonaLearnOptions,
  deps: PersonaLearnDeps,
): Promise<PersonaLearnReport> {
  const mine = options.personas.filter(
    (_persona, index) => index % options.shard.count === options.shard.index,
  );
  if (options.apply && mine.length > 0) {
    const stored = await deps.store.listPersonaVersions?.(mine[0]!.id);
    if (stored === null || stored === undefined) {
      throw new Error("persona_versions is missing: apply migration 0017 first");
    }
  }
  const entries: PersonaLearnReportEntry[] = [];
  for (const persona of mine) {
    const start = await loadVersion(deps.store, persona);
    const run = learnPersona(
      persona,
      start.deckId,
      start.weights,
      options.firstRound,
      options.rounds,
      {
        tuneGames: options.tuneGames,
        confirmGames: options.confirmGames,
        seed: options.seed,
        budget: options.budget,
        cache: deps.cache,
        ...(deps.shouldStop === undefined ? {} : { shouldStop: deps.shouldStop }),
        ...(deps.play === undefined ? {} : { play: deps.play }),
        ...(deps.screen === undefined ? {} : { screen: deps.screen }),
      },
      (result) =>
        deps.log?.(
          `${persona.id} round ${result.round}: ${describeChanges(result.changes)}: ` +
            `${result.outcome} (screen ${result.screen?.changed ?? "-"}/${result.screen?.positions ?? "-"}, ` +
            `tune ${result.tune.pairsWon}/${result.tune.differingPairs} of ${result.tune.pairs} pairs` +
            (result.confirm === null
              ? ")"
              : `, confirm ${result.confirm.pairsWon}/${result.confirm.differingPairs} of ${result.confirm.pairs})`),
        ),
    );
    const applied: number[] = [];
    if (options.apply) {
      for (const result of run.results) {
        if (!result.accepted) continue;
        // Relê a cada gravação: o servidor pode ter trocado o deck enquanto o
        // aprendizado rodava, e essa troca não se perde.
        const latest = await loadVersion(deps.store, persona);
        const weights = {
          ...latest.weights,
          ...Object.fromEntries(result.changes.map((change) => [change.key, change.to])),
        };
        const record = nextVersion(
          persona,
          latest,
          { weights, reason: learningReason(result) },
          deps.now(),
        );
        if ((await deps.store.appendPersonaVersion?.(record)) !== true) {
          throw new Error(`Could not save version ${record.version} of ${persona.id}`);
        }
        applied.push(record.version);
      }
    }
    entries.push({
      personaId: persona.id,
      styleId: persona.styleId,
      deckId: start.deckId,
      startVersion: start.version,
      startWeights: start.weights,
      endWeights: run.weights,
      variations: run.results,
      applied,
    });
  }
  const variations = entries.flatMap((entry) => entry.variations);
  const count = (outcome: VariationResult["outcome"]): number =>
    variations.filter((result) => result.outcome === outcome).length;
  return {
    issue: 1354,
    rule: "accepted only with 30+ decisive pairs and a 95% Wilson lower bound above 50% among them, on tuning seeds and again on separate confirmation seeds",
    seed: options.seed,
    budget: options.budget,
    tuneGames: options.tuneGames,
    confirmGames: options.confirmGames,
    totals: {
      variationsTested: variations.length,
      accepted: count("accepted"),
      rejectedTune: count("rejected-tune"),
      rejectedConfirm: count("rejected-confirm"),
      clearlyWorse: count("clearly-worse"),
      tooFewDifferences: count("too-few-differences"),
      discarded: count("discarded"),
      stopped: count("stopped"),
      gamesUsed: variations.reduce(
        (sum, result) => sum + result.tune.games + (result.confirm?.games ?? 0),
        0,
      ),
      gamesMissing: variations.reduce<number | null>(
        (best, { gamesMissing: missing }) =>
          missing === null ? best : best === null ? missing : Math.min(best, missing),
        null,
      ),
    },
    personas: entries,
  };
}

/** Rusher × saver no deck de kuroz7, nas seeds 1..n: turno do primeiro ataque. */
export function runStyleCheck(seeds: number, log?: (line: string) => void) {
  const persona = personaById("kuroz7");
  return ["BrassBrawler", "SandCastle"].map((opponentId) => {
    const opponent = personaById(opponentId);
    const turns = Array.from({ length: seeds }, (_, index): [number, number] => {
      const pair: [number, number] = [
        firstAttackTurn(persona, baselineWeights("rusher"), opponent, index + 1),
        firstAttackTurn(persona, baselineWeights("saver"), opponent, index + 1),
      ];
      log?.(`${opponentId} seed ${index + 1}: rusher turn ${pair[0]}, saver turn ${pair[1]}`);
      return pair;
    });
    return { opponent: opponentId, ...compareAttackTurns(turns), turns };
  });
}

async function main(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Run persona learning without NODE_ENV=production (see #1359)");
  }
  const options = parsePersonaLearnArgs(argv);
  if (options.styleCheck !== undefined) {
    const result = runStyleCheck(options.styleCheck, (line) =>
      process.stderr.write(`persona-learn: ${line}\n`),
    );
    const serialized = `${JSON.stringify(result)}\n`;
    if (options.out === undefined) process.stdout.write(serialized);
    else writeFileSync(options.out, serialized);
    return;
  }
  const databaseUrl = resolvePersonaLearnDatabaseUrl(options);
  const store: OnlineStore =
    databaseUrl === undefined ? new MemoryOnlineStore() : createPostgresOnlineStore(databaseUrl);
  try {
    if (options.history !== undefined) {
      const records = await store.listPersonaVersions?.(options.history.id);
      if (records === null || records === undefined) {
        throw new Error("persona_versions is missing: apply migration 0017 first");
      }
      process.stdout.write(`${JSON.stringify(records, null, 2)}\n`);
      return;
    }
    if (options.rollback !== undefined) {
      const records = await store.listPersonaVersions?.(options.rollback.id);
      if (records === null || records === undefined) {
        throw new Error("persona_versions is missing: apply migration 0017 first");
      }
      const record = rollbackVersion(options.rollback, records, Date.now());
      if (record === null) throw new Error(`${options.rollback.id} has no previous version`);
      if ((await store.appendPersonaVersion?.(record)) !== true) {
        throw new Error("Could not save the rollback version");
      }
      process.stdout.write(`${JSON.stringify(record, null, 2)}\n`);
      return;
    }
    const deadline =
      options.maxMinutes === undefined ? null : performance.now() + options.maxMinutes * 60_000;
    const report = await runPersonaLearning(options, {
      store,
      cache: fileLearningCache(options.stateDir, options.shard.index),
      now: () => Date.now(),
      shouldStop: () => options.replayOnly || (deadline !== null && performance.now() >= deadline),
      log: (line) => process.stderr.write(`persona-learn: ${line}\n`),
    });
    const serialized = `${JSON.stringify(report, null, 2)}\n`;
    if (options.out === undefined) process.stdout.write(serialized);
    else {
      writeFileSync(options.out, serialized);
      process.stdout.write(
        `persona-learn: wrote ${options.out} (${report.totals.variationsTested} variations, ${report.totals.accepted} accepted)\n`,
      );
    }
  } finally {
    await store.close?.();
  }
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  void main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
