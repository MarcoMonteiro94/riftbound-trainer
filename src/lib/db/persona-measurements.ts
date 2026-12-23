/**
 * Medições da régua das personas (#1365/#1393): `persona_measurements`
 * (migrations 0019 e 0020), uma linha por versão da régua, persona, versão,
 * jogador e bot. Só ferramentas de servidor gravam e leem.
 *
 * A 0020 acrescenta o id da rodada, os decks cobertos, a diferença pareada
 * contra a versão anterior, a herança de versão só de pesos e as impressões da
 * régua (por bot, decks e seeds). Sem a 0019 ou a 0020, a leitura volta vazia e
 * a gravação `false`: nada quebra antes da migration.
 */
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PersonaVersionRecord } from "../sim/online/persona-versions";
import { isMissingPersonaSchemaError } from "./schema-compat";

export type PersonaMeasurementsDb = NodePgDatabase<Record<string, unknown>>;

export interface PersonaMeasurement {
  readonly rulerVersion: string;
  readonly personaId: string;
  readonly personaVersion: number;
  readonly player: string;
  readonly botLevel: string;
  readonly deckId: string;
  readonly games: number;
  readonly wins: number;
  readonly unfinished: number;
  readonly ciLow: number;
  readonly ciHigh: number;
  readonly avgTurns: number;
  readonly avgPoints: number;
  readonly avgBotPoints: number;
}

export interface PersonaDeckResult {
  readonly deckIndex: number;
  readonly games: number;
  readonly wins: number;
}

export interface PersonaMeasurementRound extends PersonaMeasurement {
  readonly roundId: string | null;
  readonly pairs: number | null;
  readonly botDecks: readonly number[];
  readonly deckResults: readonly PersonaDeckResult[];
  readonly pairedVersion: number | null;
  readonly pairedGames: number | null;
  readonly pairedDifference: number | null;
  readonly pairedCiLow: number | null;
  readonly pairedCiHigh: number | null;
  readonly inheritedFromVersion: number | null;
  readonly noEffectOnPlay: boolean;
  readonly rulerBots: Readonly<Record<string, string>>;
  readonly rulerDecks: string | null;
  readonly rulerSeeds: string | null;
  readonly measuredAt: number;
}

/** Linha a gravar: a 0019 aceita os campos antigos; a 0020 aceita os novos. */
export type PersonaMeasurementInput = PersonaMeasurement & {
  readonly roundId?: string | null;
  readonly pairs?: number | null;
  readonly botDecks?: readonly number[];
  readonly deckResults?: readonly PersonaDeckResult[];
  readonly pairedVersion?: number | null;
  readonly pairedGames?: number | null;
  readonly pairedDifference?: number | null;
  readonly pairedCiLow?: number | null;
  readonly pairedCiHigh?: number | null;
  readonly inheritedFromVersion?: number | null;
  readonly noEffectOnPlay?: boolean;
  readonly rulerBots?: Readonly<Record<string, string>>;
  readonly rulerDecks?: string | null;
  readonly rulerSeeds?: string | null;
  readonly measuredAt?: number;
};

export interface PersonaRankedPoint {
  readonly personaId: string;
  readonly matchId: string;
  readonly season: string;
  readonly at: number;
  readonly before: number;
  readonly after: number;
  readonly delta: number;
  readonly won: boolean;
}

interface CodedError {
  readonly code?: unknown;
  readonly message?: unknown;
  readonly cause?: unknown;
}

function errorChain(error: unknown): CodedError[] {
  const chain: CodedError[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 6 && typeof current === "object" && current !== null; depth += 1) {
    chain.push(current as CodedError);
    current = (current as CodedError).cause;
  }
  return chain;
}

/** Falta a 0019 (tabela) ou a 0020 (colunas novas): a leitura fica vazia. */
function isMissingMeasurementSchemaError(error: unknown): boolean {
  for (const entry of errorChain(error)) {
    const code = typeof entry.code === "string" ? entry.code : null;
    if (code === "42703") return true;
    if (code === "42P01") return true;
    const message = typeof entry.message === "string" ? entry.message : "";
    if (/relation "persona_measurements" does not exist/i.test(message)) return true;
    if (/column "[^"]*" does not exist/i.test(message)) return true;
  }
  return false;
}

async function unlessMissing<T>(fallback: T, task: () => Promise<T>): Promise<T> {
  try {
    return await task();
  } catch (error) {
    if (isMissingPersonaSchemaError(error) || isMissingMeasurementSchemaError(error)) {
      return fallback;
    }
    throw error;
  }
}

/** `false` sem a migration 0019. */
export function hasPersonaMeasurements(db: PersonaMeasurementsDb): Promise<boolean> {
  return unlessMissing(false, async () => {
    await db.execute(sql`select 1 from persona_measurements limit 0`);
    return true;
  });
}

/** `false` sem a migration 0020 (colunas novas da tabela da 0019). */
export function hasPersonaMeasurementRounds(db: PersonaMeasurementsDb): Promise<boolean> {
  return unlessMissing(false, async () => {
    await db.execute(sql`
      select round_id, pairs, bot_decks, deck_results, paired_version, paired_games,
        paired_difference, paired_ci_low, paired_ci_high, inherited_from_version,
        no_effect_on_play, ruler_bots, ruler_decks, ruler_seeds
      from persona_measurements limit 0
    `);
    return true;
  });
}

function jsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function jsonObject(value: unknown): Record<string, string> {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, string>;
  }
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, string>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function nullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

/**
 * Grava tudo ou nada. Uma medição com menos partidas não apaga uma maior da
 * mesma linha; repetir a mesma rodada (mesmo número de partidas) não duplica
 * nem troca o id da rodada. `false` sem a migration 0019 ou a 0020.
 */
export function savePersonaMeasurements(
  db: PersonaMeasurementsDb,
  rows: readonly PersonaMeasurementInput[],
): Promise<boolean> {
  return unlessMissing(false, async () => {
    await db.transaction(async (tx) => {
      for (const row of rows) {
        const measuredAt =
          row.measuredAt === undefined ? null : new Date(row.measuredAt).toISOString();
        await tx.execute(sql`
          insert into persona_measurements as kept
            (ruler_version, persona_id, persona_version, player, bot_level, deck_id,
             games, wins, unfinished, ci_low, ci_high, avg_turns, avg_points, avg_bot_points,
             round_id, pairs, bot_decks, deck_results, paired_version, paired_games,
             paired_difference, paired_ci_low, paired_ci_high, inherited_from_version,
             no_effect_on_play, ruler_bots, ruler_decks, ruler_seeds, measured_at)
          values (
            ${row.rulerVersion}, ${row.personaId}, ${row.personaVersion}, ${row.player},
            ${row.botLevel}, ${row.deckId}, ${row.games}, ${row.wins}, ${row.unfinished},
            ${row.ciLow}, ${row.ciHigh}, ${row.avgTurns}, ${row.avgPoints}, ${row.avgBotPoints},
            ${row.roundId ?? null}, ${row.pairs ?? null},
            ${JSON.stringify(row.botDecks ?? [])}::jsonb,
            ${JSON.stringify(row.deckResults ?? [])}::jsonb,
            ${row.pairedVersion ?? null}, ${row.pairedGames ?? null},
            ${row.pairedDifference ?? null}, ${row.pairedCiLow ?? null},
            ${row.pairedCiHigh ?? null}, ${row.inheritedFromVersion ?? null},
            ${row.noEffectOnPlay === true},
            ${JSON.stringify(row.rulerBots ?? {})}::jsonb,
            ${row.rulerDecks ?? null}, ${row.rulerSeeds ?? null},
            coalesce(${measuredAt}::timestamptz, clock_timestamp())
          )
          on conflict (ruler_version, persona_id, persona_version, player, bot_level)
          do update set
            deck_id = excluded.deck_id, games = excluded.games, wins = excluded.wins,
            unfinished = excluded.unfinished, ci_low = excluded.ci_low,
            ci_high = excluded.ci_high, avg_turns = excluded.avg_turns,
            avg_points = excluded.avg_points, avg_bot_points = excluded.avg_bot_points,
            round_id = excluded.round_id, pairs = excluded.pairs,
            bot_decks = excluded.bot_decks, deck_results = excluded.deck_results,
            paired_version = excluded.paired_version, paired_games = excluded.paired_games,
            paired_difference = excluded.paired_difference,
            paired_ci_low = excluded.paired_ci_low, paired_ci_high = excluded.paired_ci_high,
            inherited_from_version = excluded.inherited_from_version,
            no_effect_on_play = excluded.no_effect_on_play,
            ruler_bots = excluded.ruler_bots, ruler_decks = excluded.ruler_decks,
            ruler_seeds = excluded.ruler_seeds, measured_at = excluded.measured_at
          where excluded.games > kept.games
        `);
      }
    });
    return true;
  });
}

/** Uma versão da régua por vez (nunca se misturam); `null` sem a migration 0019. */
export function listPersonaMeasurements(
  db: PersonaMeasurementsDb,
  rulerVersion: string,
): Promise<PersonaMeasurement[] | null> {
  return unlessMissing<PersonaMeasurement[] | null>(null, async () => {
    const result = await db.execute(sql`
      select ruler_version as "rulerVersion", persona_id as "personaId",
        persona_version as "personaVersion", player, bot_level as "botLevel",
        deck_id as "deckId", games, wins, unfinished, ci_low as "ciLow",
        ci_high as "ciHigh", avg_turns as "avgTurns", avg_points as "avgPoints",
        avg_bot_points as "avgBotPoints"
      from persona_measurements
      where ruler_version = ${rulerVersion}
      order by persona_id, persona_version, player, bot_level
    `);
    return result.rows as unknown as PersonaMeasurement[];
  });
}

/**
 * Todas as medições com os campos da 0020, em ordem estável. `null` sem a
 * 0019 ou sem a 0020 (a leitura do painel devolve vazio).
 */
export function listPersonaMeasurementRounds(
  db: PersonaMeasurementsDb,
): Promise<PersonaMeasurementRound[] | null> {
  return unlessMissing<PersonaMeasurementRound[] | null>(null, async () => {
    const result = await db.execute(sql`
      select ruler_version as "rulerVersion", persona_id as "personaId",
        persona_version as "personaVersion", player, bot_level as "botLevel",
        deck_id as "deckId", games, wins, unfinished, ci_low as "ciLow",
        ci_high as "ciHigh", avg_turns as "avgTurns", avg_points as "avgPoints",
        avg_bot_points as "avgBotPoints",
        round_id as "roundId", pairs, bot_decks as "botDecks",
        deck_results as "deckResults", paired_version as "pairedVersion",
        paired_games as "pairedGames", paired_difference as "pairedDifference",
        paired_ci_low as "pairedCiLow", paired_ci_high as "pairedCiHigh",
        inherited_from_version as "inheritedFromVersion",
        no_effect_on_play as "noEffectOnPlay", ruler_bots as "rulerBots",
        ruler_decks as "rulerDecks", ruler_seeds as "rulerSeeds",
        extract(epoch from measured_at) * 1000 as "measuredAt"
      from persona_measurements
      order by ruler_version, persona_id, persona_version, player, bot_level
    `);
    return (result.rows as unknown as Record<string, unknown>[]).map((row) => ({
      rulerVersion: String(row.rulerVersion),
      personaId: String(row.personaId),
      personaVersion: Number(row.personaVersion),
      player: String(row.player),
      botLevel: String(row.botLevel),
      deckId: String(row.deckId),
      games: Number(row.games),
      wins: Number(row.wins),
      unfinished: Number(row.unfinished),
      ciLow: Number(row.ciLow),
      ciHigh: Number(row.ciHigh),
      avgTurns: Number(row.avgTurns),
      avgPoints: Number(row.avgPoints),
      avgBotPoints: Number(row.avgBotPoints),
      roundId: row.roundId === null || row.roundId === undefined ? null : String(row.roundId),
      pairs: nullableNumber(row.pairs),
      botDecks: jsonArray<number>(row.botDecks).map(Number),
      deckResults: jsonArray<PersonaDeckResult>(row.deckResults).map((deck) => ({
        deckIndex: Number(deck.deckIndex),
        games: Number(deck.games),
        wins: Number(deck.wins),
      })),
      pairedVersion: nullableNumber(row.pairedVersion),
      pairedGames: nullableNumber(row.pairedGames),
      pairedDifference: nullableNumber(row.pairedDifference),
      pairedCiLow: nullableNumber(row.pairedCiLow),
      pairedCiHigh: nullableNumber(row.pairedCiHigh),
      inheritedFromVersion: nullableNumber(row.inheritedFromVersion),
      noEffectOnPlay: row.noEffectOnPlay === true,
      rulerBots: jsonObject(row.rulerBots),
      rulerDecks:
        row.rulerDecks === null || row.rulerDecks === undefined ? null : String(row.rulerDecks),
      rulerSeeds:
        row.rulerSeeds === null || row.rulerSeeds === undefined ? null : String(row.rulerSeeds),
      measuredAt: Number(row.measuredAt),
    }));
  });
}

/** Histórico de versões de todas as personas (uma consulta; sem a 0017 fica vazio). */
export function listAllPersonaVersions(db: PersonaMeasurementsDb): Promise<PersonaVersionRecord[]> {
  return unlessMissing<PersonaVersionRecord[]>([], async () => {
    const result = await db.execute(sql`
      select persona_id, version, weights, deck_id, reason, previous_version,
        extract(epoch from created_at) * 1000 as created_ms
      from persona_versions
      order by persona_id, version
    `);
    return (result.rows as unknown as Record<string, unknown>[]).map((row) => ({
      personaId: String(row.persona_id),
      version: Number(row.version),
      weights: jsonObject(row.weights) as unknown as PersonaVersionRecord["weights"],
      deckId: String(row.deck_id),
      reason: String(row.reason),
      previousVersion: Number(row.previous_version),
      createdAt: Math.round(Number(row.created_ms)),
    }));
  });
}

/**
 * Pontos Ranked de cada persona por data, numa consulta só: as duas pontas de
 * `ranked_matches` (account_p1/account_p2) ligadas ao `ranked_id` das personas,
 * com os ratings antes e depois. Ordenado por persona, data e match_id.
 */
export function listPersonaRankedPoints(db: PersonaMeasurementsDb): Promise<PersonaRankedPoint[]> {
  return unlessMissing<PersonaRankedPoint[]>([], async () => {
    const result = await db.execute(sql`
      select persona_id, match_id, season,
        extract(epoch from created_at) * 1000 as at_ms,
        rating_before, rating_after, won
      from (
        (select p.id as persona_id, m.match_id, m.season, m.created_at,
          m.p1_rating_before as rating_before, m.p1_rating_after as rating_after,
          (m.winner_seat = 'p1') as won
         from ranked_matches m
         join personas p on p.ranked_id = m.account_p1)
        union all
        (select p.id as persona_id, m.match_id, m.season, m.created_at,
          m.p2_rating_before as rating_before, m.p2_rating_after as rating_after,
          (m.winner_seat = 'p2') as won
         from ranked_matches m
         join personas p on p.ranked_id = m.account_p2)
      ) as sides
      order by persona_id, created_at, match_id
    `);
    return (result.rows as unknown as Record<string, unknown>[]).map((row) => {
      const before = Number(row.rating_before);
      const after = Number(row.rating_after);
      return {
        personaId: String(row.persona_id),
        matchId: String(row.match_id),
        season: String(row.season),
        at: Math.round(Number(row.at_ms)),
        before,
        after,
        delta: after - before,
        won: row.won === true,
      };
    });
  });
}
