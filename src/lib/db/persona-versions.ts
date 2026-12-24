/**
 * Repositório do aprendizado das personas (#1318): o histórico de versões
 * (`persona_versions`, migration 0017) e as contas sobre `match_history` que o
 * servidor faz entre uma partida e outra. Sem a tabela ou as colunas de
 * persona, as leituras voltam vazias em vez de falhar: o código é publicado
 * antes da migration.
 */
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type {
  LegendResult,
  PersonaMatchSample,
  PersonaVersionRecord,
} from "../sim/online/persona-versions";
import { isMissingPersonaSchemaError } from "./schema-compat";

export type PersonaVersionsDb = NodePgDatabase<Record<string, unknown>>;

interface VersionRow {
  readonly persona_id: string;
  readonly version: number;
  readonly weights: Record<string, number>;
  readonly deck_id: string;
  readonly reason: string;
  readonly previous_version: number;
  readonly created_ms: string | number;
}

async function unlessMissing<T>(fallback: T, task: () => Promise<T>): Promise<T> {
  try {
    return await task();
  } catch (error) {
    if (isMissingPersonaSchemaError(error)) return fallback;
    throw error;
  }
}

/** Histórico de uma persona (versão crescente); `null` sem a migration 0017. */
export function listPersonaVersions(
  db: PersonaVersionsDb,
  personaId: string,
): Promise<PersonaVersionRecord[] | null> {
  return unlessMissing<PersonaVersionRecord[] | null>(null, async () => {
    const result = await db.execute(sql`
      select persona_id, version, weights, deck_id, reason, previous_version,
        extract(epoch from created_at) * 1000 as created_ms
      from persona_versions
      where persona_id = ${personaId}
      order by version
    `);
    return (result.rows as unknown as VersionRow[]).map((row) => ({
      personaId: row.persona_id,
      version: Number(row.version),
      weights: row.weights,
      deckId: row.deck_id,
      reason: row.reason,
      previousVersion: Number(row.previous_version),
      createdAt: Math.round(Number(row.created_ms)),
    }));
  });
}

/** Deck da última versão de cada persona; `null` sem a migration 0017. */
export function latestPersonaDecks(db: PersonaVersionsDb): Promise<Record<string, string> | null> {
  return unlessMissing<Record<string, string> | null>(null, async () => {
    const result = await db.execute(sql`
      select distinct on (persona_id) persona_id, deck_id
      from persona_versions
      order by persona_id, version desc
    `);
    return Object.fromEntries(
      (result.rows as unknown as Pick<VersionRow, "persona_id" | "deck_id">[]).map((row) => [
        row.persona_id,
        row.deck_id,
      ]),
    );
  });
}

/** `false` sem a migration 0017 ou quando o número de versão já existe. */
export function appendPersonaVersion(
  db: PersonaVersionsDb,
  record: PersonaVersionRecord,
): Promise<boolean> {
  return unlessMissing(false, async () => {
    const result = await db.execute(sql`
      insert into persona_versions
        (persona_id, version, weights, deck_id, reason, previous_version, created_at)
      values (
        ${record.personaId}, ${record.version}, ${JSON.stringify(record.weights)}::jsonb,
        ${record.deckId}, ${record.reason}, ${record.previousVersion},
        ${new Date(record.createdAt).toISOString()}::timestamptz
      )
      on conflict (persona_id, version) do nothing
      returning version
    `);
    return result.rows.length > 0;
  });
}

/** Partidas terminadas da persona, da mais nova à mais antiga. */
export function personaRecentMatches(
  db: PersonaVersionsDb,
  personaId: string,
  limit: number,
): Promise<PersonaMatchSample[]> {
  const capped = Math.max(0, Math.trunc(limit));
  return unlessMissing<PersonaMatchSample[]>([], async () => {
    const result = await db.execute(sql`
      select legend, won, extract(epoch from finished_at) * 1000 as finished_ms
      from (
        (select p1_legend as legend, winner_seat = 'p1' as won, finished_at, match_id
          from match_history where p1_persona_id = ${personaId}
          order by finished_at desc limit ${capped})
        union all
        (select p2_legend as legend, winner_seat = 'p2' as won, finished_at, match_id
          from match_history where p2_persona_id = ${personaId}
          order by finished_at desc limit ${capped})
      ) as mine
      order by finished_at desc, match_id desc
      limit ${capped}
    `);
    return (
      result.rows as unknown as { legend: string; won: boolean; finished_ms: string | number }[]
    ).map((row) => ({
      legend: row.legend,
      won: row.won,
      finishedAt: Math.round(Number(row.finished_ms)),
    }));
  });
}

/**
 * Vitórias por Legend na temporada com o mesmo recorte das Estatísticas: dois
 * lados identificados (conta ou persona), não o mesmo, e sem espelhos.
 */
export function legendResults(
  db: PersonaVersionsDb,
  season: string,
  since = 0,
): Promise<LegendResult[]> {
  return unlessMissing<LegendResult[]>([], async () => {
    const result = await db.execute(sql`
      with played as materialized (
        select p1_legend, p2_legend, winner_seat
        from match_history
        where season = ${season}
          and finished_at >= ${new Date(since).toISOString()}::timestamptz
          and p1_legend <> p2_legend
          and (p1_account_id is not null or p1_persona_id is not null)
          and (p2_account_id is not null or p2_persona_id is not null)
          and (p1_account_id is null or p2_account_id is null or p1_account_id <> p2_account_id)
          and (p1_persona_id is null or p2_persona_id is null or p1_persona_id <> p2_persona_id)
      )
      select legend, count(*)::int as games, (count(*) filter (where won))::int as wins
      from (
        select p1_legend as legend, winner_seat = 'p1' as won from played
        union all
        select p2_legend as legend, winner_seat = 'p2' as won from played
      ) as sides
      group by legend
      order by legend
    `);
    return (result.rows as unknown as LegendResult[]).map((row) => ({
      legend: row.legend,
      games: Number(row.games),
      wins: Number(row.wins),
    }));
  });
}
