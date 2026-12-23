/**
 * Leituras da lista do admin (#1362): mesas em andamento e últimas partidas com
 * persona. Só leitura de `online_rooms`, `online_matches` e `match_history`;
 * recebe o `db` por argumento (roda em `pnpm test:db`).
 */
import { and, asc, desc, eq, gt, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { FinishedMatch } from "@/lib/live-matches";
import type { Seat } from "@/lib/sim/engine";
import { matchHistory, onlineMatches, onlineRooms, personas, profiles } from "./schema";
import { isMissingPersonaSchemaError } from "./schema-compat";

type Db = NodePgDatabase<Record<string, unknown>>;

export const LIVE_TABLES_LIMIT = 10;
export const RECENT_MATCHES_LIMIT = 20;
/** Mesa sem jogada nem criação recente sai de "Live now" (#1468). */
export const LIVE_TABLE_STALE_MS = 10 * 60 * 1000;

/** Mesas com pelo menos um assento de persona e partida `playing`, da mais antiga à mais nova. */
export async function listLiveTableRows(db: Db, now = Date.now()) {
  return db
    .select({
      code: onlineRooms.code,
      mode: onlineRooms.mode,
      seats: onlineRooms.seats,
      matchId: onlineMatches.id,
      config: onlineMatches.config,
      deckLists: onlineMatches.deckLists,
      deckMeta: onlineMatches.deckMeta,
      intents: onlineMatches.intents,
      createdAt: onlineMatches.createdAt,
    })
    .from(onlineRooms)
    .innerJoin(onlineMatches, eq(onlineMatches.id, onlineRooms.currentMatchId))
    .where(
      and(
        eq(onlineMatches.status, "playing"),
        eq(onlineRooms.practice, false),
        gt(onlineRooms.expiresAt, new Date(now)),
        gt(onlineMatches.updatedAt, new Date(now - LIVE_TABLE_STALE_MS)),
        sql`(${onlineRooms.seats} -> 'p1' ->> 'personaId' is not null or ${onlineRooms.seats} -> 'p2' ->> 'personaId' is not null)`,
      ),
    )
    .orderBy(asc(onlineMatches.createdAt), asc(onlineMatches.id))
    .limit(LIVE_TABLES_LIMIT);
}

export type LiveTableRow = Awaited<ReturnType<typeof listLiveTableRows>>[number];

/** Últimas partidas terminadas com persona, com os nicks já resolvidos. */
export async function listRecentPersonaMatches(db: Db): Promise<FinishedMatch[]> {
  try {
    return await readRecent(db);
  } catch (error) {
    // Banco sem a migration 0016: não há partida com persona para listar.
    if (isMissingPersonaSchemaError(error)) return [];
    throw error;
  }
}

async function readRecent(db: Db): Promise<FinishedMatch[]> {
  const rows = await db
    .select()
    .from(matchHistory)
    .where(or(isNotNull(matchHistory.p1PersonaId), isNotNull(matchHistory.p2PersonaId)))
    .orderBy(desc(matchHistory.finishedAt), desc(matchHistory.matchId))
    .limit(RECENT_MATCHES_LIMIT);
  if (rows.length === 0) return [];
  const ids = (values: readonly (string | null)[]) => [
    ...new Set(values.filter((value): value is string => value !== null)),
  ];
  const personaIds = ids(rows.flatMap((row) => [row.p1PersonaId, row.p2PersonaId]));
  const accountIds = ids(rows.flatMap((row) => [row.p1AccountId, row.p2AccountId]));
  const [nickRows, roomRows, profileRows] = await Promise.all([
    db
      .select({ id: personas.id, nick: personas.nick })
      .from(personas)
      .where(inArray(personas.id, personaIds)),
    db
      .select({ id: onlineRooms.id, seats: onlineRooms.seats })
      .from(onlineRooms)
      .where(inArray(onlineRooms.id, ids(rows.map((row) => row.roomId)))),
    accountIds.length === 0
      ? Promise.resolve([])
      : db
          .select({ id: profiles.id, name: profiles.displayName })
          .from(profiles)
          .where(inArray(profiles.id, accountIds)),
  ]);
  const nicks = new Map(nickRows.map((row) => [row.id, row.nick]));
  const rooms = new Map(roomRows.map((row) => [row.id, row.seats]));
  const names = new Map(profileRows.map((row) => [row.id, row.name]));

  return rows.map((row) => {
    const player = (seat: Seat) => {
      const personaId = seat === "p1" ? row.p1PersonaId : row.p2PersonaId;
      const accountId = seat === "p1" ? row.p1AccountId : row.p2AccountId;
      // A pessoa aparece com o nome que usou na sala; sala expirada cai no perfil.
      const nick =
        (personaId === null ? rooms.get(row.roomId)?.[seat]?.name : nicks.get(personaId)) ??
        (accountId === null ? null : names.get(accountId)) ??
        "Player";
      return { nick, legend: seat === "p1" ? row.p1Legend : row.p2Legend };
    };
    return {
      matchId: row.matchId,
      mode: row.mode === "ranked" ? "ranked" : "casual",
      players: { p1: player("p1"), p2: player("p2") },
      winner: row.winnerSeat === "p2" ? "p2" : "p1",
      endReason: row.endReason === "concede" ? "concede" : "victory",
      score:
        row.p1Score === null || row.p2Score === null ? null : { p1: row.p1Score, p2: row.p2Score },
      turns: row.turns,
      durationMs: row.durationMs,
      finishedAt: row.finishedAt.getTime(),
    };
  });
}
