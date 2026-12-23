/**
 * Modo rápido das personas (#1317): joga lotes persona x persona sem espera
 * (sem o relógio de jogada do servidor), grava cada partida terminada com a
 * mesma marca de persona do online (`p1_persona_id`/`p2_persona_id`, e Ranked
 * com o `ranked_id` fixo no Elo) e imprime o relatório de calibração: vitórias
 * por deck, por persona e a ordem dos decks contra a colocação publicada nos
 * torneios de `TOURNAMENT_DECKS`.
 *
 * Uso:
 *   pnpm personas:fast -- --games=1104 --seed=1 --mode=ranked
 *   pnpm personas:fast -- --out=docs/personas-calibration-1317.json
 *   pnpm personas:fast -- --store=postgres --database-url=postgresql://...
 *   pnpm personas:fast -- --store=postgres --allow-production --database-url=postgresql://...
 *
 * `--store=memory` (default) usa o `MemoryOnlineStore` e descarta no fim;
 * `--store=postgres` exige `DATABASE_URL` (ou `--database-url`) e grava
 * `match_history`/`ranked_*` de verdade (as personas precisam da migration
 * 0016 aplicada) com a versão atual de cada persona. Fora de loopback exige `--allow-production` explícito, a
 * mesma trava do `reset:matches` (produção só com o OK do Marco). `--now` fixa
 * a base dos timestamps (lotes fatiados ficam iguais); sem ele, a base é o
 * horário atual menos (`--start` + `--games`) segundos, para nenhuma partida
 * terminar no futuro. Trabalho pesado: rodar com `nice -n 10` e no máximo 4
 * processos no PC compartilhado.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { assertDatabaseTarget } from "@/lib/db/target-guard";
import {
  MemoryOnlineStore,
  seasonFor,
  type OnlineStore,
  type RankedProfile,
} from "@/lib/sim/online";
import {
  DEFAULT_FAST_GAMES,
  runPersonaFastBatch,
  recordPersonaFastMatch,
  summarizePersonaFastRecords,
  type PersonaFastRecord,
  type PersonaFastSummary,
} from "@/server/online/personas/fast";
import {
  catalogProfile,
  currentVersion,
  PERSONAS,
  PERSONA_RANKED_IDS,
  personaRankedId,
} from "@/server/online/personas";
import { createPostgresOnlineStore } from "@/server/online/postgres-store";

function positiveInt(raw: string, name: string): number {
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be a positive integer, got "${raw}"`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer, got "${raw}"`);
  }
  return value;
}

export interface PersonaArenaOptions {
  readonly games: number;
  readonly startIndex: number;
  readonly seed: number;
  readonly mode: "ranked" | "casual";
  readonly store: "memory" | "postgres";
  readonly databaseUrl: string | undefined;
  readonly allowProduction: boolean;
  readonly out: string | undefined;
  readonly jsonl: string | undefined;
  readonly rawNow: string | undefined;
  readonly json: boolean;
}

export function parsePersonaArenaArgs(argv: readonly string[]): PersonaArenaOptions {
  const { values } = parseArgs({
    args: argv[0] === "--" ? argv.slice(1) : argv,
    options: {
      games: { type: "string", default: String(DEFAULT_FAST_GAMES) },
      start: { type: "string", default: "0" },
      seed: { type: "string", default: "1" },
      mode: { type: "string", default: "ranked" },
      store: { type: "string", default: "memory" },
      "database-url": { type: "string" },
      "allow-production": { type: "boolean", default: false },
      out: { type: "string" },
      jsonl: { type: "string" },
      now: { type: "string" },
      json: { type: "boolean", default: false },
    },
  });
  const games = positiveInt(values.games, "--games");
  if (!/^\d+$/.test(values.start ?? "")) {
    throw new Error(`--start must be a non-negative integer, got "${values.start}"`);
  }
  const startIndex = Number(values.start);
  const seed = Number(values.seed);
  if (!Number.isSafeInteger(seed))
    throw new Error(`--seed must be an integer, got "${values.seed}"`);
  const rawMode = values.mode;
  if (rawMode !== "ranked" && rawMode !== "casual") {
    throw new Error(`--mode must be ranked or casual, got "${rawMode}"`);
  }
  if (values.store !== "memory" && values.store !== "postgres") {
    throw new Error(`--store must be memory or postgres, got "${values.store}"`);
  }
  return {
    games,
    startIndex,
    seed,
    mode: rawMode,
    store: values.store,
    databaseUrl: values["database-url"] ?? process.env.DATABASE_URL,
    allowProduction: values["allow-production"] === true,
    out: values.out,
    jsonl: values.jsonl,
    rawNow: values.now,
    json: values.json === true,
  };
}

export function resolvePersonaArenaBaseNow(
  rawNow: string | undefined,
  startIndex: number,
  games: number,
  nowMs: number = Date.now(),
): number {
  if (rawNow === undefined) return nowMs - (startIndex + games) * 1_000;
  const parsed = /^\d+$/.test(rawNow) ? Number(rawNow) : Date.parse(rawNow);
  if (!Number.isFinite(parsed)) throw new Error(`Invalid --now: ${rawNow}`);
  return parsed;
}

export function resolvePersonaArenaDatabaseUrl(
  options: Pick<PersonaArenaOptions, "store" | "databaseUrl" | "allowProduction">,
): string | undefined {
  if (options.store !== "postgres") return undefined;
  if (options.databaseUrl === undefined || options.databaseUrl.trim() === "") {
    throw new Error("--store=postgres needs DATABASE_URL or --database-url");
  }
  return assertDatabaseTarget(options.databaseUrl, {
    allowProduction: options.allowProduction,
    refusalMessage:
      "Refusing to write persona matches on a non-local database without --allow-production (production only with Marco's OK)",
  });
}

function ranks(values: readonly number[], descending: boolean): number[] {
  const order = values
    .map((value, index) => ({ value, index }))
    .sort((a, b) => (descending ? b.value - a.value : a.value - b.value));
  const result = new Array<number>(values.length).fill(0);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]!.value === order[i]!.value) j += 1;
    const average = (i + 1 + j + 1) / 2;
    for (let k = i; k <= j; k += 1) result[order[k]!.index] = average;
    i = j + 1;
  }
  return result;
}

function spearman(xs: readonly number[], ys: readonly number[]): number | null {
  if (xs.length !== ys.length || xs.length < 2) return null;
  const rx = ranks(xs, true);
  const ry = ranks(ys, false);
  const n = xs.length;
  const meanX = rx.reduce((sum, value) => sum + value, 0) / n;
  const meanY = ry.reduce((sum, value) => sum + value, 0) / n;
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let index = 0; index < n; index += 1) {
    const dx = rx[index]! - meanX;
    const dy = ry[index]! - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  if (varX === 0 || varY === 0) return null;
  return cov / Math.sqrt(varX * varY);
}

interface RatingsReport {
  readonly personaId: string;
  readonly nick: string;
  readonly rankedId: string;
  readonly rating: number;
  readonly peakRating: number;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
}

async function main(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const options = parsePersonaArenaArgs(argv);
  const { games, startIndex, seed, mode, store: storeKind } = options;
  const baseNow = resolvePersonaArenaBaseNow(options.rawNow, startIndex, games);
  const databaseUrl = resolvePersonaArenaDatabaseUrl(options);
  const store: OnlineStore =
    storeKind === "postgres"
      ? createPostgresOnlineStore(databaseUrl!)
      : new MemoryOnlineStore({ now: () => baseNow });
  const records: PersonaFastRecord[] = [];
  const startCpu = process.cpuUsage();
  const startedAt = performance.now();
  const jsonlLines: string[] = [];
  let recorded = 0;
  let lastProgress = 0;
  let finishedSoFar = 0;
  let recordError: unknown = null;
  const result = await runPersonaFastBatch({
    personas: PERSONAS,
    games,
    startIndex,
    seed,
    mode,
    now: baseNow,
    // Cada persona joga com a versão atual dela (#1318); sem nada gravado, o
    // catálogo.
    lineupFor: async (persona) => {
      const version = currentVersion(
        persona,
        (await store.listPersonaVersions?.(persona.id)) ?? [],
      );
      return {
        deckId: version.deckId,
        profile: { ...catalogProfile(persona), version: version.version, weights: version.weights },
      };
    },
    onGame: async (record) => {
      records.push(record);
      if (record.finished) finishedSoFar += 1;
      if (record.history !== null) {
        jsonlLines.push(
          JSON.stringify({
            matchId: record.matchId,
            roomId: record.roomId,
            index: record.index,
            seed: record.seed,
            mode: record.mode,
            p1PersonaId: record.p1.id,
            p2PersonaId: record.p2.id,
            p1DeckId: record.p1DeckId,
            p2DeckId: record.p2DeckId,
            winnerSeat: record.winnerSeat,
            winnerPersonaId: record.winnerPersonaId,
            reason: record.reason,
            steps: record.steps,
            turns: record.turns,
            finishedAt: record.history.finishedAt,
            p1AccountId: null,
            p2AccountId: null,
            winnerAccountId: null,
          }),
        );
        if (recordError === null) {
          try {
            await recordPersonaFastMatch(store, record, personaRankedId);
            recorded += 1;
          } catch (error) {
            recordError = error;
          }
        }
      }
      const done = records.length;
      if (done - lastProgress >= 100 || done === games) {
        lastProgress = done;
        process.stderr.write(
          `persona-arena: ${done}/${games} games (${finishedSoFar} finished so far)\n`,
        );
      }
    },
  });
  const wallMs = performance.now() - startedAt;
  const cpu = process.cpuUsage(startCpu);
  const cpuMs = (cpu.user + cpu.system) / 1000;
  const summary: PersonaFastSummary = summarizePersonaFastRecords(records, PERSONAS);

  const season = seasonFor(baseNow);
  let ratings: RatingsReport[] = [];
  if (mode === "ranked" && storeKind === "postgres" && recordError !== null) {
    throw recordError;
  }
  if (mode === "ranked") {
    const profiles: RankedProfile[] = await store.listRankedLeaderboard(season, 24);
    const byRankedId = new Map(
      PERSONAS.map((persona) => [PERSONA_RANKED_IDS[persona.id]!, persona]),
    );
    ratings = profiles
      .map((profile) => {
        const persona = byRankedId.get(profile.accountId);
        if (persona === undefined) return null;
        return {
          personaId: persona.id,
          nick: persona.nick,
          rankedId: profile.accountId,
          rating: profile.rating,
          peakRating: profile.peakRating,
          games: profile.games,
          wins: profile.wins,
          losses: profile.losses,
        };
      })
      .filter((entry): entry is RatingsReport => entry !== null);
  }

  const deckOrder = summary.decks.map((deck) => ({
    deckId: deck.deckId,
    deckName: deck.deckName,
    event: deck.event,
    placement: deck.placement,
    players: deck.players,
    games: deck.games,
    wins: deck.wins,
    losses: deck.losses,
    winRate: Number((deck.winRate * 100).toFixed(2)),
    mirrorGames: deck.mirrorGames,
  }));
  const rho = spearman(
    summary.decks.map((deck) => deck.winRate),
    summary.decks.map((deck) => deck.placement),
  );

  const report = {
    issue: 1317,
    generatedAt: new Date().toISOString(),
    command: `pnpm personas:fast -- --games=${games} --start=${startIndex} --seed=${seed} --mode=${mode} --store=${storeKind}`,
    seed,
    startIndex,
    games: result.games,
    mode,
    season,
    store: storeKind,
    engine: {
      baseNow: new Date(baseNow).toISOString(),
      elapsedMs: Math.round(wallMs),
      processCpuMs: Math.round(cpuMs),
      cpuMsPerGame: result.games === 0 ? 0 : Math.round((cpuMs / result.games) * 100) / 100,
      gamesPerSecond: wallMs === 0 ? 0 : Math.round((result.games / wallMs) * 1000 * 100) / 100,
    },
    finished: result.finished,
    unfinished: result.unfinished,
    errors: result.errors,
    recorded,
    recordError: recordError === null ? null : String(recordError),
    decks: deckOrder,
    personaStats: summary.personas,
    tournamentOrder: {
      rankByWinRate: deckOrder.map((deck) => deck.deckId),
      rankByPlacement: [...deckOrder]
        .sort((a, b) => a.placement - b.placement || a.deckId.localeCompare(b.deckId))
        .map((deck) => deck.deckId),
      spearman: rho === null ? null : Math.round(rho * 10000) / 10000,
    },
    ratings,
  };

  if (options.jsonl !== undefined) {
    writeFileSync(options.jsonl, `${jsonlLines.join("\n")}\n`);
  }
  const serialized = JSON.stringify(report, null, 2);
  if (options.out !== undefined) {
    writeFileSync(options.out, `${serialized}\n`);
  }
  if (options.json || options.out === undefined) {
    process.stdout.write(`${serialized}\n`);
  } else {
    process.stdout.write(
      `persona-arena: wrote ${options.out} (${result.games} games, ${result.finished} finished, ${result.errors} errors)\n`,
    );
  }
  await store.close?.();
  if (records.length !== result.games || result.errors > 0 || recordError !== null) {
    process.exitCode = 1;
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
