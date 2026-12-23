/**
 * Régua das personas (#1365): cada versão de persona contra Easy, Normal, Hard
 * e Master, com as mesmas seeds, os mesmos decks e os lados trocados
 * (`src/server/online/personas/ruler.ts`). Relatório em JSON.
 *
 * Uso:
 *   pnpm personas:measure -- --pairs=1 --state=/tmp/ruler --out=report.json
 *   pnpm personas:measure -- --shard=0/2 --max-minutes=35 --state=/tmp/ruler
 *   pnpm personas:measure -- --state=/tmp/ruler --replay-only --out=report.json
 *   pnpm personas:measure -- --player=planner --personas=kuroz7,VoidMuncher
 *   pnpm personas:measure -- --personas=kuroz7 --control=kuroz7
 *   pnpm personas:measure -- --store=postgres --apply --database-url=postgresql://...
 *
 * `--state=<dir>` guarda cada partida (JSONL): um lote interrompido ou fatiado
 * em processos é retomado sem repetir nada; `--replay-only` monta o relatório
 * só com o que está guardado. O diretório é de uma rodada: a chave não vê uma
 * mudança no código do jogador da persona. `--control=<persona>` mede também a persona
 * enfraquecida de propósito e a diferença pareada. Com `--store=postgres` a
 * versão medida é a atual de cada persona (sem banco, a versão 0); `--apply`
 * grava as linhas completas em `persona_measurements` (migration 0019). Fora de
 * loopback exige `--allow-production` (produção só com o OK do Marco).
 *
 * Trabalho pesado: `nice -n 10` e no máximo 2 processos no PC compartilhado.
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
import { drizzle } from "drizzle-orm/node-postgres";
import {
  hasPersonaMeasurements,
  hasPersonaMeasurementRounds,
  savePersonaMeasurements,
  type PersonaMeasurementInput,
} from "@/lib/db/persona-measurements";
import { listPersonaVersions } from "@/lib/db/persona-versions";
import { createPgPool } from "@/lib/db/pool";
import { assertDatabaseTarget } from "@/lib/db/target-guard";
import { BOT_LEVELS, isBotLevel, type BotLevel } from "@/lib/sim/ai";
import {
  catalogVersion,
  currentVersion,
  findPersona,
  PERSONAS,
  PERSONA_PLANNER_BUDGET,
  usableVersion,
  type Persona,
  type PersonaVersion,
} from "@/server/online/personas";
import {
  comparablePairedDifference,
  gamesToSeparate,
  measurementRoundId,
  pairedDifference,
  playRulerGame,
  RULER_DECKS,
  RULER_DEFAULT_PAIRS,
  RULER_PLAYERS,
  RULER_SEED,
  rulerBattery,
  rulerFingerprints,
  rulerGameKey,
  summarizeGroup,
  summarizeRuler,
  weakenedPersona,
  type RulerDifference,
  type RulerFingerprints,
  type RulerGameResult,
  type RulerGameSpec,
  type RulerGroupRow,
  type RulerPlayed,
  type RulerPlayerName,
  type RulerRow,
} from "@/server/online/personas/ruler";

export interface PersonaMeasureOptions {
  readonly personas: readonly Persona[];
  readonly levels: readonly BotLevel[];
  readonly player: RulerPlayerName;
  readonly pairs: number;
  readonly budget: number;
  readonly control: Persona | undefined;
  readonly stateDir: string | undefined;
  readonly shard: { readonly index: number; readonly count: number };
  readonly maxMinutes: number | undefined;
  readonly replayOnly: boolean;
  readonly store: "memory" | "postgres";
  readonly databaseUrl: string | undefined;
  readonly allowProduction: boolean;
  readonly apply: boolean;
  readonly out: string | undefined;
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

export function parsePersonaMeasureArgs(argv: readonly string[]): PersonaMeasureOptions {
  const { values } = parseArgs({
    args: argv[0] === "--" ? argv.slice(1) : [...argv],
    options: {
      personas: { type: "string" },
      levels: { type: "string" },
      player: { type: "string", default: "heuristic" },
      pairs: { type: "string", default: String(RULER_DEFAULT_PAIRS) },
      budget: { type: "string", default: String(PERSONA_PLANNER_BUDGET) },
      control: { type: "string" },
      state: { type: "string" },
      shard: { type: "string", default: "0/1" },
      "max-minutes": { type: "string" },
      "replay-only": { type: "boolean", default: false },
      store: { type: "string", default: "memory" },
      "database-url": { type: "string" },
      "allow-production": { type: "boolean", default: false },
      apply: { type: "boolean", default: false },
      out: { type: "string" },
    },
  });
  const player = RULER_PLAYERS.find((name) => name === values.player);
  if (player === undefined) {
    throw new Error(`--player must be heuristic or planner, got "${values.player}"`);
  }
  // Repetido contaria a mesma partida duas vezes.
  const list = (raw: string): string[] => [...new Set(raw.split(",").map((item) => item.trim()))];
  const levels =
    values.levels === undefined
      ? BOT_LEVELS
      : list(values.levels).map((level) => {
          if (!isBotLevel(level)) throw new Error(`Unknown bot level "${level}"`);
          return level;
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
  if (values.apply === true && values.store !== "postgres") {
    throw new Error("--apply needs --store=postgres");
  }
  // O orçamento não entra na chave da tabela: outro orçamento misturaria linhas.
  const budget = wholeNumber(values.budget, "--budget", 1);
  if (values.apply === true && budget !== PERSONA_PLANNER_BUDGET) {
    throw new Error(`--apply needs the server planner budget (${PERSONA_PLANNER_BUDGET})`);
  }
  return {
    personas: values.personas === undefined ? PERSONAS : list(values.personas).map(personaById),
    levels,
    player,
    pairs: wholeNumber(values.pairs, "--pairs", 1),
    budget,
    control: values.control === undefined ? undefined : personaById(values.control),
    stateDir: values.state,
    shard: { index: Number(shard[1]), count: Number(shard[2]) },
    maxMinutes: maxMinutes === undefined ? undefined : Number(maxMinutes),
    replayOnly: values["replay-only"] === true,
    store: values.store,
    databaseUrl: values["database-url"] ?? process.env.DATABASE_URL,
    allowProduction: values["allow-production"] === true,
    apply: values.apply === true,
    out: values.out,
  };
}

export function resolvePersonaMeasureDatabaseUrl(
  options: Pick<PersonaMeasureOptions, "store" | "databaseUrl" | "allowProduction">,
): string | undefined {
  if (options.store !== "postgres") return undefined;
  return assertDatabaseTarget(options.databaseUrl, {
    allowProduction: options.allowProduction,
    refusalMessage:
      "Refusing to use a non-local database without --allow-production (production only with Marco's OK)",
  });
}

export interface RulerCache {
  get(key: string): RulerGameResult | undefined;
  put(key: string, result: RulerGameResult): void;
}

/** Lê os `*.jsonl` de `dir` (todas as fatias) e acrescenta no da fatia atual. */
export function fileRulerCache(dir: string | undefined, shardIndex: number): RulerCache {
  const results = new Map<string, RulerGameResult>();
  if (dir === undefined) {
    return { get: (key) => results.get(key), put: (key, value) => void results.set(key, value) };
  }
  mkdirSync(dir, { recursive: true });
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".jsonl")) continue;
    for (const line of readFileSync(path.join(dir, file), "utf8").split("\n")) {
      if (line === "") continue;
      try {
        const row = JSON.parse(line) as { key: string; result: RulerGameResult };
        results.set(row.key, row.result);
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
    get: (key) => results.get(key),
    put: (key, result) => {
      results.set(key, result);
      appendFileSync(target, `${JSON.stringify({ key, result })}\n`);
    },
  };
}

export interface RulerSampleSize {
  /** `all`: os quatro bots juntos. */
  readonly level: BotLevel | "all";
  readonly winRate: number;
  /** Partidas por versão para separar 5 pontos (95% de confiança, 80% de poder). */
  readonly gamesNeeded: number;
  /** Média do que já foi jogado por versão de persona. */
  readonly gamesPerVersion: number;
  readonly gamesMissing: number;
}

export interface PersonaMeasureReport {
  readonly issue: 1365;
  readonly rulerVersion: string;
  readonly roundId: string;
  readonly rulerFingerprint: RulerFingerprints;
  readonly seed: number;
  readonly pairs: number;
  readonly player: RulerPlayerName;
  readonly budget: number | null;
  /** Partidas por persona e bot na bateria completa. */
  readonly gamesPerRow: number;
  /** Falso se faltam partidas (outra fatia, tempo esgotado ou só repetição). */
  readonly complete: boolean;
  readonly games: number;
  readonly missing: number;
  readonly errors: readonly string[];
  /** Médias do grupo que não cobrem todos os decks dos bots. */
  readonly warnings: readonly string[];
  readonly rows: readonly RulerRow[];
  readonly group: readonly RulerGroupRow[];
  readonly sampleSize: readonly RulerSampleSize[];
  readonly control: {
    readonly personaId: string;
    readonly original: readonly RulerRow[];
    readonly weakened: readonly RulerRow[];
    readonly difference: RulerDifference;
  } | null;
}

export interface PersonaMeasureDeps {
  readonly cache: RulerCache;
  readonly versionOf: (persona: Persona) => Promise<PersonaVersion>;
  /** Versão anterior da persona (para herança e diferença pareada). */
  readonly previousVersionOf?: (
    persona: Persona,
    current: PersonaVersion,
  ) => Promise<PersonaVersion | null>;
  readonly rulerVersion: string;
  readonly rulerFingerprint?: RulerFingerprints;
  readonly shouldStop?: () => boolean;
  /** Troca o motor de partida (testes). */
  readonly play?: (spec: RulerGameSpec) => RulerGameResult;
  readonly log?: (line: string) => void;
}

function sampleSizes(rows: readonly RulerRow[]): RulerSampleSize[] {
  const levels = [...new Set(rows.map((row) => row.level))];
  return [...levels, "all" as const].flatMap((level) => {
    const mine = level === "all" ? rows : rows.filter((row) => row.level === level);
    const games = mine.reduce((sum, row) => sum + row.games, 0);
    if (games === 0) return [];
    const winRate = mine.reduce((sum, row) => sum + row.wins, 0) / games;
    const gamesNeeded = gamesToSeparate(winRate);
    // O que já foi jogado de fato, em média, por versão de persona.
    const versions = new Set(mine.map((row) => `${row.personaId}|${row.personaVersion}`));
    const gamesPerVersion = Math.floor(games / versions.size);
    return [
      {
        level,
        winRate,
        gamesNeeded,
        gamesPerVersion,
        gamesMissing: Math.max(0, gamesNeeded - gamesPerVersion),
      },
    ];
  });
}

/**
 * Só a ordem de jogar. As raias (uma persona/versão por raia) avançam juntas e
 * cada uma começa por um deck diferente (a de índice p pelo deck p % 8); os
 * níveis e os assentos de um deck andam juntos. Assim um lote cortado não fica
 * preso a um ou dois decks.
 */
function queueOrder(
  lanes: readonly (readonly RulerGameSpec[])[],
  options: Pick<PersonaMeasureOptions, "pairs" | "levels">,
): RulerGameSpec[] {
  const block = options.levels.length * 2;
  const decks = RULER_DECKS.length;
  const queue: RulerGameSpec[] = [];
  for (let pair = 0; pair < options.pairs; pair += 1) {
    for (let step = 0; step < decks; step += 1) {
      for (let p = 0; p < lanes.length; p += 1) {
        const lane = lanes[p]!;
        const start = (pair * decks + ((p + step) % decks)) * block;
        queue.push(...lane.slice(start, start + block));
      }
    }
  }
  return queue;
}

export async function runPersonaMeasure(
  options: PersonaMeasureOptions,
  deps: PersonaMeasureDeps,
): Promise<PersonaMeasureReport> {
  const battery = { rulerVersion: deps.rulerVersion, pairs: options.pairs, levels: options.levels };
  const budget = options.player === "planner" ? { budget: options.budget } : {};
  interface Plan {
    readonly persona: Persona;
    readonly version: PersonaVersion;
    readonly previous: PersonaVersion | null;
    readonly inherited: boolean;
    readonly currentSpecs: readonly RulerGameSpec[];
    readonly previousSpecs: readonly RulerGameSpec[];
  }
  const plans: Plan[] = [];
  for (const persona of options.personas) {
    const version = await deps.versionOf(persona);
    const previous =
      version.version > 0 ? ((await deps.previousVersionOf?.(persona, version)) ?? null) : null;
    // Só pesos novos na heurística: o comportamento não muda, herda a medição
    // da versão anterior. Troca de deck não herda.
    const inherited =
      options.player === "heuristic" && previous !== null && previous.deckId === version.deckId;
    const specs = (v: PersonaVersion): RulerGameSpec[] =>
      rulerBattery({ persona, version: v, player: options.player, ...budget }, battery);
    plans.push({
      persona,
      version,
      previous,
      inherited,
      currentSpecs: specs(version),
      previousSpecs: previous === null ? [] : specs(previous),
    });
  }
  const specs: RulerGameSpec[] = plans.flatMap((plan) => [...plan.currentSpecs]);
  const controlOriginal = new Set<RulerGameSpec>();
  const controlWeak: RulerGameSpec[] = [];
  if (options.control !== undefined) {
    const version = await deps.versionOf(options.control);
    const subject = { persona: options.control, version, player: options.player, ...budget };
    for (const spec of rulerBattery(subject, battery)) controlOriginal.add(spec);
    controlWeak.push(
      ...rulerBattery({ ...subject, persona: weakenedPersona(options.control) }, battery),
    );
  }
  const lanes: RulerGameSpec[][] = [];
  for (const plan of plans) {
    if (!plan.inherited) lanes.push([...plan.currentSpecs]);
    if (plan.previous !== null) lanes.push([...plan.previousSpecs]);
  }
  // O controle vem primeiro: um lote cortado pelo tempo não fica sem ele.
  const queue = [...controlOriginal, ...controlWeak, ...queueOrder(lanes, options)];
  const results = new Map<string, RulerGameResult>();
  const play = deps.play ?? ((spec: RulerGameSpec) => playRulerGame(spec));
  let played = 0;
  for (const [index, spec] of queue.entries()) {
    const key = rulerGameKey(spec);
    if (results.has(key)) continue;
    let result = deps.cache.get(key);
    if (result === undefined) {
      if (index % options.shard.count !== options.shard.index) continue;
      if (deps.shouldStop?.() === true) continue;
      result = play(spec);
      deps.cache.put(key, result);
      played += 1;
      if (played % 25 === 0) deps.log?.(`${played} games played (${index + 1}/${queue.length})`);
    }
    results.set(key, result);
  }
  // A versão herdada usa o resultado da anterior no mesmo slot de partida.
  for (const plan of plans) {
    if (!plan.inherited || plan.previous === null) continue;
    const slot = (spec: RulerGameSpec): string =>
      [spec.level, spec.deckIndex, spec.pair, spec.personaSeat].join("|");
    const previousBySlot = new Map(plan.previousSpecs.map((spec) => [slot(spec), spec]));
    for (const current of plan.currentSpecs) {
      const previous = previousBySlot.get(slot(current));
      if (previous === undefined) continue;
      const result = results.get(rulerGameKey(previous));
      if (result !== undefined) results.set(rulerGameKey(current), result);
    }
  }
  const playedOf = (list: Iterable<RulerGameSpec>): RulerPlayed[] =>
    [...list].flatMap((spec) => {
      const result = results.get(rulerGameKey(spec));
      return result === undefined ? [] : [{ spec, result }];
    });
  const games = playedOf(specs);
  const previousPlayed = playedOf(plans.flatMap((plan) => [...plan.previousSpecs]));
  const rows = summarizeRuler(games).map((row) => {
    const plan = plans.find(
      (candidate) =>
        candidate.persona.id === row.personaId && candidate.version.version === row.personaVersion,
    );
    if (plan === undefined) return row;
    if (plan.inherited && plan.previous !== null) {
      return {
        ...row,
        inheritedFromVersion: plan.previous.version,
        noEffectOnPlay: true,
        paired: null,
      };
    }
    if (plan.previous === null) return row;
    const current = games.filter(
      (game) =>
        game.spec.persona.id === row.personaId &&
        game.spec.version.version === row.personaVersion &&
        game.spec.player === row.player &&
        game.spec.level === row.level,
    );
    const previous = previousPlayed.filter(
      (game) =>
        game.spec.persona.id === row.personaId &&
        game.spec.version.version === plan.previous!.version &&
        game.spec.player === row.player &&
        game.spec.level === row.level,
    );
    const difference = comparablePairedDifference(previous, current);
    return {
      ...row,
      paired: difference === null ? null : { ...difference, version: plan.previous.version },
    };
  });
  const group = summarizeGroup(rows);
  const warnings = group
    .filter((row) => row.decks < RULER_DECKS.length)
    .map(
      (row) =>
        `${row.player} vs ${row.level}: only ${row.decks} of ${RULER_DECKS.length} bot decks covered`,
    );
  for (const warning of warnings) deps.log?.(warning);
  const gamesPerRow = RULER_DECKS.length * options.pairs * 2;
  let control: PersonaMeasureReport["control"] = null;
  if (options.control !== undefined) {
    const original = playedOf(controlOriginal);
    const weakened = playedOf(controlWeak);
    control = {
      personaId: options.control.id,
      original: summarizeRuler(original),
      weakened: summarizeRuler(weakened),
      difference: pairedDifference(original, weakened),
    };
  }
  const missing = queue.filter((spec) => !results.has(rulerGameKey(spec))).length;
  const roundId = measurementRoundId({
    rulerVersion: deps.rulerVersion,
    seed: RULER_SEED,
    pairs: options.pairs,
    player: options.player,
    ...(options.player === "planner" ? { budget: options.budget } : {}),
    levels: options.levels,
    personas: plans.map((plan) => ({
      personaId: plan.persona.id,
      version: plan.version.version,
    })),
  });
  return {
    issue: 1365,
    rulerVersion: deps.rulerVersion,
    roundId,
    rulerFingerprint: deps.rulerFingerprint ?? {
      version: deps.rulerVersion,
      bots: Object.fromEntries(BOT_LEVELS.map((level) => [level, ""])) as Record<BotLevel, string>,
      decks: "",
      seeds: "",
    },
    seed: RULER_SEED,
    pairs: options.pairs,
    player: options.player,
    budget: options.player === "planner" ? options.budget : null,
    gamesPerRow,
    complete: missing === 0,
    games: games.length,
    missing,
    errors: [...new Set([...results.values()].flatMap((r) => (r.error === null ? [] : [r.error])))],
    warnings,
    rows,
    group,
    sampleSize: sampleSizes(rows),
    control,
  };
}

/** Só linhas com a bateria inteira viram medição (o controle nunca é gravado). */
export function measurementsOf(report: PersonaMeasureReport): PersonaMeasurementInput[] {
  return report.rows
    .filter(
      (row) =>
        row.games === report.gamesPerRow &&
        row.botDecks.length === RULER_DECKS.length &&
        row.deckResults.length === RULER_DECKS.length,
    )
    .map((row) => ({
      rulerVersion: row.rulerVersion,
      personaId: row.personaId,
      personaVersion: row.personaVersion,
      player: row.player,
      botLevel: row.level,
      deckId: row.deckId,
      games: row.games,
      wins: row.wins,
      unfinished: row.unfinished,
      ciLow: row.interval.low,
      ciHigh: row.interval.high,
      avgTurns: row.avgTurns,
      avgPoints: row.avgPoints,
      avgBotPoints: row.avgBotPoints,
      roundId: report.roundId,
      pairs: report.pairs,
      botDecks: row.botDecks,
      deckResults: row.deckResults,
      pairedVersion: row.paired?.version ?? null,
      pairedGames: row.paired?.games ?? null,
      pairedDifference: row.paired?.difference ?? null,
      pairedCiLow: row.paired?.interval.low ?? null,
      pairedCiHigh: row.paired?.interval.high ?? null,
      inheritedFromVersion: row.inheritedFromVersion,
      noEffectOnPlay: row.noEffectOnPlay,
      rulerBots: report.rulerFingerprint.bots,
      rulerDecks: report.rulerFingerprint.decks,
      rulerSeeds: report.rulerFingerprint.seeds,
    }));
}

async function main(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const options = parsePersonaMeasureArgs(argv);
  const databaseUrl = resolvePersonaMeasureDatabaseUrl(options);
  const pool = databaseUrl === undefined ? null : createPgPool(databaseUrl);
  const db = pool === null ? null : drizzle(pool);
  try {
    if (options.apply && !(await hasPersonaMeasurements(db!))) {
      throw new Error("persona_measurements is missing: apply migration 0019 first");
    }
    if (options.apply && !(await hasPersonaMeasurementRounds(db!))) {
      throw new Error("persona_measurements columns are missing: apply migration 0020 first");
    }
    const deadline =
      options.maxMinutes === undefined ? null : performance.now() + options.maxMinutes * 60_000;
    const recordsCache = new Map<string, Awaited<ReturnType<typeof listPersonaVersions>>>();
    const recordsOf = async (persona: Persona) => {
      if (!recordsCache.has(persona.id)) {
        recordsCache.set(
          persona.id,
          db === null ? null : await listPersonaVersions(db, persona.id),
        );
      }
      return recordsCache.get(persona.id) ?? null;
    };
    const fingerprint = rulerFingerprints();
    const report = await runPersonaMeasure(options, {
      cache: fileRulerCache(options.stateDir, options.shard.index),
      versionOf: async (persona) => currentVersion(persona, (await recordsOf(persona)) ?? []),
      previousVersionOf: async (persona, current) => {
        if (current.version <= 0) return null;
        if (current.previousVersion === 0) return catalogVersion(persona);
        const records = (await recordsOf(persona)) ?? [];
        const record = records.find((entry) => entry.version === current.previousVersion);
        return record === undefined ? null : usableVersion(persona, record);
      },
      rulerVersion: fingerprint.version,
      rulerFingerprint: fingerprint,
      shouldStop: () => options.replayOnly || (deadline !== null && performance.now() >= deadline),
      log: (line) => process.stderr.write(`persona-measure: ${line}\n`),
    });
    if (options.apply) {
      if (report.errors.length > 0) {
        throw new Error(`Not saving: games failed with "${report.errors[0]}"`);
      }
      const rows = measurementsOf(report);
      if (!(await savePersonaMeasurements(db!, rows))) {
        throw new Error("Could not save: persona_measurements or personas is missing");
      }
      process.stderr.write(`persona-measure: saved ${rows.length} rows\n`);
    }
    const serialized = `${JSON.stringify(report, null, 2)}\n`;
    if (options.out === undefined) process.stdout.write(serialized);
    else {
      writeFileSync(options.out, serialized);
      process.stdout.write(
        `persona-measure: wrote ${options.out} (${report.games} games, ${report.missing} missing, ruler ${report.rulerVersion})\n`,
      );
    }
  } finally {
    await pool?.end();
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
