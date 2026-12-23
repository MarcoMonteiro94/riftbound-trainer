/**
 * Repositório dos replays (#1364) sobre `match_replays`. Recebe o `db` como
 * argumento (roda em `pnpm test:db`). Sem a migration 0018, gravar responde
 * `false` e ler responde `null`, sem erro (mesmo padrão de `schema-compat.ts`).
 */

import { and, eq, or, sql, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { matchReplaySchema, type MatchReplay } from "../sim/replay/format";
import { matchHistory, matchReplays } from "./schema";
import { isMissingPersonaSchemaError } from "./schema-compat";

export type ReplayDb = NodePgDatabase<Record<string, unknown>>;

/** Partidas entre duas personas: só as mais recentes ficam. */
export const PERSONA_REPLAY_LIMIT = 200;

export function isMissingReplayTableError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && typeof current === "object" && current !== null; depth += 1) {
    const { code, message, cause } = current as {
      code?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (
      typeof message === "string" &&
      (/relation "match_replays" does not exist/i.test(message) ||
        (code === "42P01" && message.includes("match_replays")))
    ) {
      return true;
    }
    current = cause;
  }
  return false;
}

async function prunePersonaReplays(db: ReplayDb, limit: number): Promise<void> {
  try {
    await db.execute(sql`
      delete from match_replays where match_id in (
        select r.match_id from match_replays r
        join match_history h on h.match_id = r.match_id
        where h.p1_persona_id is not null and h.p2_persona_id is not null
        order by h.finished_at desc, h.match_id desc
        offset ${limit}
      )
    `);
  } catch (error) {
    // Sem a migration 0016 não há partida de persona para limpar.
    if (!isMissingPersonaSchemaError(error)) throw error;
  }
}

export async function recordMatchReplay(
  db: ReplayDb,
  matchId: string,
  replay: MatchReplay,
  personaLimit: number = PERSONA_REPLAY_LIMIT,
): Promise<boolean> {
  const { v, ...columns } = replay;
  try {
    await db
      .insert(matchReplays)
      .values({ matchId, formatVersion: v, ...columns })
      .onConflictDoNothing();
  } catch (error) {
    if (isMissingReplayTableError(error)) return false;
    throw error;
  }
  await prunePersonaReplays(db, personaLimit);
  return true;
}

export interface UserReplay {
  readonly matchId: string;
  /** O assento de quem lê; `p1` para o admin que não jogou. */
  readonly viewerSeat: "p1" | "p2";
  /** Quem lê não jogou (admin): os passos usam o nome dos dois. */
  readonly spectator: boolean;
  readonly replay: MatchReplay;
}

/**
 * O replay para quem jogou a partida (ou o admin). Inexistente, de outra conta
 * e sem a tabela devolvem o mesmo `null`. A projeção não lê conta nem persona.
 */
export async function getMatchReplay(
  db: ReplayDb,
  {
    matchId,
    accountId,
    admin,
  }: { readonly matchId: string; readonly accountId: string; readonly admin: boolean },
): Promise<UserReplay | null> {
  const own: SQL | undefined = admin
    ? undefined
    : or(eq(matchHistory.p1AccountId, accountId), eq(matchHistory.p2AccountId, accountId));
  try {
    const [row] = await db
      .select({
        replay: matchReplays,
        p1AccountId: matchHistory.p1AccountId,
        p2AccountId: matchHistory.p2AccountId,
      })
      .from(matchReplays)
      .innerJoin(matchHistory, eq(matchHistory.matchId, matchReplays.matchId))
      .where(and(eq(matchReplays.matchId, matchId), own));
    if (row === undefined) return null;
    const { formatVersion, ...columns } = row.replay;
    const parsed = matchReplaySchema.safeParse({ ...columns, v: formatVersion });
    if (!parsed.success) return null;
    const viewerSeat = row.p2AccountId === accountId ? "p2" : "p1";
    return {
      matchId,
      viewerSeat,
      spectator: row.p1AccountId !== accountId && row.p2AccountId !== accountId,
      replay: parsed.data,
    };
  } catch (error) {
    if (isMissingReplayTableError(error)) return null;
    throw error;
  }
}
