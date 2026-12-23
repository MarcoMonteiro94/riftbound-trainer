/**
 * Medições da régua das personas (#1365): `persona_measurements` (migration
 * 0019), uma linha por versão da régua, persona, versão, jogador e bot. Só
 * ferramentas de servidor gravam e leem. Sem a tabela, a leitura volta `null`
 * e a gravação `false`: nada quebra antes da migration.
 */
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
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

async function unlessMissing<T>(fallback: T, task: () => Promise<T>): Promise<T> {
  try {
    return await task();
  } catch (error) {
    if (isMissingPersonaSchemaError(error)) return fallback;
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

/**
 * Grava tudo ou nada. Uma medição com menos partidas não apaga uma maior da
 * mesma linha. `false` sem a migration 0019.
 */
export function savePersonaMeasurements(
  db: PersonaMeasurementsDb,
  rows: readonly PersonaMeasurement[],
): Promise<boolean> {
  return unlessMissing(false, async () => {
    await db.transaction(async (tx) => {
      for (const row of rows) {
        await tx.execute(sql`
          insert into persona_measurements as kept
            (ruler_version, persona_id, persona_version, player, bot_level, deck_id,
             games, wins, unfinished, ci_low, ci_high, avg_turns, avg_points, avg_bot_points)
          values (
            ${row.rulerVersion}, ${row.personaId}, ${row.personaVersion}, ${row.player},
            ${row.botLevel}, ${row.deckId}, ${row.games}, ${row.wins}, ${row.unfinished},
            ${row.ciLow}, ${row.ciHigh}, ${row.avgTurns}, ${row.avgPoints}, ${row.avgBotPoints}
          )
          on conflict (ruler_version, persona_id, persona_version, player, bot_level)
          do update set
            deck_id = excluded.deck_id, games = excluded.games, wins = excluded.wins,
            unfinished = excluded.unfinished, ci_low = excluded.ci_low,
            ci_high = excluded.ci_high, avg_turns = excluded.avg_turns,
            avg_points = excluded.avg_points, avg_bot_points = excluded.avg_bot_points,
            measured_at = now()
          where excluded.games >= kept.games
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
