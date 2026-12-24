/**
 * Vínculo jogo → série da melhor de 3 (#1487) sobre `match_series_games`,
 * migration 0024, opcional: sem a tabela, gravar responde `false` sem erro
 * (mesmo padrão de `match-replays.ts`). Recebe o `db` como argumento.
 */

import { asc, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { SeriesGameLink } from "../sim/online/store";
import { matchSeriesGames } from "./schema";

export type SeriesDb = NodePgDatabase<Record<string, unknown>>;

export function isMissingSeriesTableError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && typeof current === "object" && current !== null; depth += 1) {
    const { code, message, cause } = current as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (
      typeof message === "string" &&
      (/relation "match_series_games" does not exist/i.test(message) ||
        (code === "42P01" && message.includes("match_series_games")))
    ) {
      return true;
    }
    current = cause;
  }
  return false;
}

/** Links a game's history row to its series, once. */
export async function recordSeriesGame(db: SeriesDb, link: SeriesGameLink): Promise<boolean> {
  try {
    await db.insert(matchSeriesGames).values(link).onConflictDoNothing();
    return true;
  } catch (error) {
    if (isMissingSeriesTableError(error)) return false;
    throw error;
  }
}

/** The games of a series in order; empty without the table. */
export async function listSeriesGames(db: SeriesDb, seriesId: string): Promise<SeriesGameLink[]> {
  try {
    const rows = await db
      .select()
      .from(matchSeriesGames)
      .where(eq(matchSeriesGames.seriesId, seriesId))
      .orderBy(asc(matchSeriesGames.game));
    return rows.map(({ matchId, seriesId: series, game }) => ({ matchId, seriesId: series, game }));
  } catch (error) {
    if (isMissingSeriesTableError(error)) return [];
    throw error;
  }
}
