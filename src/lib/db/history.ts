/**
 * Repositório do histórico de partidas online (#1044/#1046) sobre
 * `match_history`. Recebe o `db` como argumento (roda em `pnpm test:db`).
 * `recordMatchHistory` é idempotente por `match_id` (`ON CONFLICT DO NOTHING`
 * seguido de leitura da linha existente); list/get/summary leem colunas
 * explícitas e nunca tocam salas/partidas efêmeras.
 */
import { and, desc, eq, or, sql, type SQL } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
  validateMatchHistoryInput,
  type MatchHistoryAccountSummary,
  type MatchHistoryFilter,
  type MatchHistoryInput,
  type MatchHistoryModeSummary,
  type MatchHistoryRecord,
  type MatchHistorySummary,
} from "@/lib/sim/online";
import { matchHistory } from "./schema";

export type HistoryDb = PostgresJsDatabase<Record<string, unknown>>;

type HistoryRow = typeof matchHistory.$inferSelect;

function recordFromRow(row: HistoryRow): MatchHistoryRecord {
  return {
    matchId: row.matchId,
    roomId: row.roomId,
    rematchOf: row.rematchOf,
    mode: row.mode === "ranked" ? "ranked" : "casual",
    season: row.season,
    startedAt: row.startedAt.getTime(),
    finishedAt: row.finishedAt.getTime(),
    durationMs: row.durationMs,
    endReason: row.endReason === "victory" ? "victory" : "concede",
    winnerSeat: row.winnerSeat === "p2" ? "p2" : "p1",
    p1AccountId: row.p1AccountId,
    p2AccountId: row.p2AccountId,
    winnerAccountId: row.winnerAccountId,
    p1Deck: {
      source:
        row.p1DeckSource === "starter" || row.p1DeckSource === "saved"
          ? row.p1DeckSource
          : "custom",
      deckId: row.p1DeckId,
      name: row.p1DeckName,
      legend: row.p1Legend,
      champion: row.p1Champion,
    },
    p2Deck: {
      source:
        row.p2DeckSource === "starter" || row.p2DeckSource === "saved"
          ? row.p2DeckSource
          : "custom",
      deckId: row.p2DeckId,
      name: row.p2DeckName,
      legend: row.p2Legend,
      champion: row.p2Champion,
    },
    createdAt: row.createdAt.getTime(),
  };
}

function clampLimit(limit: number | undefined, fallback = 100): number {
  if (limit === undefined || !Number.isFinite(limit)) return fallback;
  return Math.min(500, Math.max(0, Math.trunc(limit)));
}

function filterConditions(filter: MatchHistoryFilter): SQL[] {
  const conditions: SQL[] = [];
  if (filter.accountId !== undefined) {
    conditions.push(
      or(
        eq(matchHistory.p1AccountId, filter.accountId),
        eq(matchHistory.p2AccountId, filter.accountId),
      )!,
    );
  }
  if (filter.mode !== undefined) conditions.push(eq(matchHistory.mode, filter.mode));
  if (filter.season !== undefined) conditions.push(eq(matchHistory.season, filter.season));
  return conditions;
}

/**
 * Persists one finished match once (idempotent by `matchId`). A duplicate call
 * returns the originally stored row without changing any column.
 */
export async function recordMatchHistory(
  db: HistoryDb,
  input: MatchHistoryInput,
): Promise<MatchHistoryRecord> {
  validateMatchHistoryInput(input);
  const [inserted] = await db
    .insert(matchHistory)
    .values({
      matchId: input.matchId,
      roomId: input.roomId,
      rematchOf: input.rematchOf,
      mode: input.mode,
      season: input.season,
      startedAt: new Date(input.startedAt),
      finishedAt: new Date(input.finishedAt),
      durationMs: Math.trunc(input.durationMs),
      endReason: input.endReason,
      winnerSeat: input.winnerSeat,
      p1AccountId: input.p1AccountId,
      p2AccountId: input.p2AccountId,
      winnerAccountId: input.winnerAccountId,
      p1DeckSource: input.p1Deck.source,
      p1DeckId: input.p1Deck.deckId,
      p1DeckName: input.p1Deck.name,
      p1Legend: input.p1Deck.legend,
      p1Champion: input.p1Deck.champion,
      p2DeckSource: input.p2Deck.source,
      p2DeckId: input.p2Deck.deckId,
      p2DeckName: input.p2Deck.name,
      p2Legend: input.p2Deck.legend,
      p2Champion: input.p2Deck.champion,
      createdAt: new Date(input.createdAt ?? input.finishedAt),
    })
    .onConflictDoNothing({ target: matchHistory.matchId })
    .returning();
  if (inserted !== undefined) return recordFromRow(inserted);
  const [existing] = await db
    .select()
    .from(matchHistory)
    .where(eq(matchHistory.matchId, input.matchId));
  if (existing === undefined) {
    throw new Error(`Match history ${input.matchId} could not be recorded`);
  }
  return recordFromRow(existing);
}

/** Match history newest first (`finished_at desc, match_id desc`). */
export async function listMatchHistory(
  db: HistoryDb,
  filter: MatchHistoryFilter = {},
): Promise<MatchHistoryRecord[]> {
  const conditions = filterConditions(filter);
  const rows = await db
    .select()
    .from(matchHistory)
    .where(conditions.length === 0 ? undefined : and(...conditions))
    .orderBy(desc(matchHistory.finishedAt), desc(matchHistory.matchId))
    .limit(clampLimit(filter.limit));
  return rows.map(recordFromRow);
}

/** Reads one history row by match id, or `null` when absent. */
export async function getMatchHistory(
  db: HistoryDb,
  matchId: string,
): Promise<MatchHistoryRecord | null> {
  const [row] = await db.select().from(matchHistory).where(eq(matchHistory.matchId, matchId));
  return row === undefined ? null : recordFromRow(row);
}

/** Totals for the filtered matches (plus account W/L when `accountId` is given). */
export async function getMatchHistorySummary(
  db: HistoryDb,
  filter: MatchHistoryFilter = {},
): Promise<MatchHistorySummary> {
  const conditions = filterConditions(filter);
  const where = conditions.length === 0 ? undefined : and(...conditions);
  const [totals] = await db
    .select({
      games: sql<number>`count(*)::int`,
      casual: sql<number>`count(*) filter (where ${matchHistory.mode} = 'casual')::int`,
      ranked: sql<number>`count(*) filter (where ${matchHistory.mode} = 'ranked')::int`,
    })
    .from(matchHistory)
    .where(where);
  const games = Number(totals?.games ?? 0);
  const byMode = { casual: Number(totals?.casual ?? 0), ranked: Number(totals?.ranked ?? 0) };
  if (filter.accountId === undefined) return { games, byMode };

  const accountId = filter.accountId;
  const accountConditions = filterConditions({ ...filter, accountId });
  const [account] = await db
    .select({
      games: sql<number>`count(*)::int`,
      wins: sql<number>`count(*) filter (where ${matchHistory.winnerAccountId} = ${accountId})::int`,
      casualGames: sql<number>`count(*) filter (where ${matchHistory.mode} = 'casual')::int`,
      casualWins: sql<number>`count(*) filter (where ${matchHistory.mode} = 'casual' and ${matchHistory.winnerAccountId} = ${accountId})::int`,
      rankedGames: sql<number>`count(*) filter (where ${matchHistory.mode} = 'ranked')::int`,
      rankedWins: sql<number>`count(*) filter (where ${matchHistory.mode} = 'ranked' and ${matchHistory.winnerAccountId} = ${accountId})::int`,
    })
    .from(matchHistory)
    .where(and(...accountConditions));
  const modeSummary = (modeGames: number, modeWins: number): MatchHistoryModeSummary => ({
    games: modeGames,
    wins: modeWins,
    losses: modeGames - modeWins,
  });
  const accountGames = Number(account?.games ?? 0);
  const accountWins = Number(account?.wins ?? 0);
  const summary: MatchHistoryAccountSummary = {
    accountId,
    games: accountGames,
    wins: accountWins,
    losses: accountGames - accountWins,
    byMode: {
      casual: modeSummary(Number(account?.casualGames ?? 0), Number(account?.casualWins ?? 0)),
      ranked: modeSummary(Number(account?.rankedGames ?? 0), Number(account?.rankedWins ?? 0)),
    },
  };
  return { games, byMode, account: summary };
}
