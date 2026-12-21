/**
 * Repositório das APIs do próprio usuário (S6, #1100) sobre `match_history`,
 * `ranked_profiles`, `ranked_matches` e `profiles.display_name`. Recebe o `db`
 * como argumento (roda em `pnpm test:db`). A conta vem sempre da sessão no
 * handler; toda consulta filtra por ela. Nenhuma projeção carrega e-mail,
 * account UUID, deck list, mãos, log ou intents; o nome do oponente usa
 * fallback "Player". Com o pool `pg` max 10 (#1135), histórico e standing
 * Ranked correm em paralelo no mesmo deadline de leitura.
 */
import { and, desc, eq, gt, gte, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  encodeMatchCursor,
  streakForAccount,
  summarizeAccountMatches,
  topDecksForAccount,
  validateMatchCursor,
  type MatchCursor,
  type PeriodRange,
  type StatsDeckSource,
  type StatsMatchRecord,
} from "@/lib/stats";
import {
  ME_TOP_DECKS_LIMIT,
  projectUserMatchDetail,
  projectUserMatchItem,
  projectUserStats,
  type RankedRatingSnapshot,
  type UserMatchDetail,
  type UserMatchItem,
  type UserMatchModeFilter,
  type UserMatchesPage,
  type UserStatsRanked,
  type UserStatsResponse,
} from "@/lib/me-stats";
import { PROVISIONAL_GAMES } from "@/lib/sim/online/ranked";
import { matchHistory, profiles, rankedMatches, rankedProfiles } from "./schema";

export type UserStatsDb = NodePgDatabase<Record<string, unknown>>;

const historyColumns = {
  matchId: matchHistory.matchId,
  mode: matchHistory.mode,
  season: matchHistory.season,
  startedAt: matchHistory.startedAt,
  finishedAt: matchHistory.finishedAt,
  durationMs: matchHistory.durationMs,
  endReason: matchHistory.endReason,
  winnerSeat: matchHistory.winnerSeat,
  p1AccountId: matchHistory.p1AccountId,
  p2AccountId: matchHistory.p2AccountId,
  winnerAccountId: matchHistory.winnerAccountId,
  p1DeckSource: matchHistory.p1DeckSource,
  p1DeckId: matchHistory.p1DeckId,
  p1DeckName: matchHistory.p1DeckName,
  p1Legend: matchHistory.p1Legend,
  p1Champion: matchHistory.p1Champion,
  p2DeckSource: matchHistory.p2DeckSource,
  p2DeckId: matchHistory.p2DeckId,
  p2DeckName: matchHistory.p2DeckName,
  p2Legend: matchHistory.p2Legend,
  p2Champion: matchHistory.p2Champion,
} as const;

interface HistoryRowShape {
  readonly matchId: string;
  readonly mode: string;
  readonly season: string;
  readonly startedAt: Date;
  readonly finishedAt: Date;
  readonly durationMs: number;
  readonly endReason: string;
  readonly winnerSeat: string;
  readonly p1AccountId: string | null;
  readonly p2AccountId: string | null;
  readonly winnerAccountId: string;
  readonly p1DeckSource: string;
  readonly p1DeckId: string | null;
  readonly p1DeckName: string;
  readonly p1Legend: string;
  readonly p1Champion: string;
  readonly p2DeckSource: string;
  readonly p2DeckId: string | null;
  readonly p2DeckName: string;
  readonly p2Legend: string;
  readonly p2Champion: string;
}

interface JoinedHistoryRow extends HistoryRowShape {
  readonly opponentDisplayName: string | null;
  readonly p1RankedBefore: number | null;
  readonly p1RankedAfter: number | null;
  readonly p2RankedBefore: number | null;
  readonly p2RankedAfter: number | null;
}

function deckSource(value: string): StatsDeckSource {
  return value === "starter" || value === "saved" ? value : "custom";
}

function recordFromRow(row: HistoryRowShape): StatsMatchRecord {
  return {
    matchId: row.matchId,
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
      source: deckSource(row.p1DeckSource),
      deckId: row.p1DeckId,
      name: row.p1DeckName,
      legend: row.p1Legend,
      champion: row.p1Champion,
    },
    p2Deck: {
      source: deckSource(row.p2DeckSource),
      deckId: row.p2DeckId,
      name: row.p2DeckName,
      legend: row.p2Legend,
      champion: row.p2Champion,
    },
  };
}

function rankedRatingsFromRow(row: JoinedHistoryRow): RankedRatingSnapshot | null {
  if (
    row.p1RankedBefore === null ||
    row.p1RankedAfter === null ||
    row.p2RankedBefore === null ||
    row.p2RankedAfter === null
  ) {
    return null;
  }
  return {
    p1RatingBefore: row.p1RankedBefore,
    p1RatingAfter: row.p1RankedAfter,
    p2RatingBefore: row.p2RankedBefore,
    p2RatingAfter: row.p2RankedAfter,
  };
}

function joinedHistoryQuery(db: UserStatsDb, accountId: string) {
  const opponentProfile = alias(profiles, "opponent_profile");
  return db
    .select({
      ...historyColumns,
      opponentDisplayName: opponentProfile.displayName,
      p1RankedBefore: rankedMatches.p1RatingBefore,
      p1RankedAfter: rankedMatches.p1RatingAfter,
      p2RankedBefore: rankedMatches.p2RatingBefore,
      p2RankedAfter: rankedMatches.p2RatingAfter,
    })
    .from(matchHistory)
    .leftJoin(
      opponentProfile,
      sql`${opponentProfile.id} = case when ${matchHistory.p1AccountId} = ${accountId}::uuid then ${matchHistory.p2AccountId} else ${matchHistory.p1AccountId} end`,
    )
    .leftJoin(rankedMatches, eq(rankedMatches.matchId, matchHistory.matchId));
}

function accountMembership(accountId: string): SQL {
  return or(eq(matchHistory.p1AccountId, accountId), eq(matchHistory.p2AccountId, accountId))!;
}

function projectRowItem(row: JoinedHistoryRow, accountId: string): UserMatchItem {
  const item = projectUserMatchItem({
    record: recordFromRow(row),
    accountId,
    opponentDisplayName: row.opponentDisplayName,
    rankedRatings: rankedRatingsFromRow(row),
  });
  if (item === null) throw new Error("User match row does not include the viewer account");
  return item;
}

async function getRankedStanding(
  db: UserStatsDb,
  accountId: string,
  season: string,
): Promise<UserStatsRanked | null> {
  const [profile] = await db
    .select({
      rating: rankedProfiles.rating,
      peakRating: rankedProfiles.peakRating,
      games: rankedProfiles.games,
      wins: rankedProfiles.wins,
      losses: rankedProfiles.losses,
    })
    .from(rankedProfiles)
    .where(and(eq(rankedProfiles.accountId, accountId), eq(rankedProfiles.season, season)))
    .limit(1);
  if (profile === undefined) return null;
  let rank: number | null = null;
  if (profile.games > 0) {
    const [ahead] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(rankedProfiles)
      .where(
        and(
          eq(rankedProfiles.season, season),
          gt(rankedProfiles.games, 0),
          or(
            gt(rankedProfiles.rating, profile.rating),
            and(eq(rankedProfiles.rating, profile.rating), gt(rankedProfiles.games, profile.games)),
            and(
              eq(rankedProfiles.rating, profile.rating),
              eq(rankedProfiles.games, profile.games),
              lt(rankedProfiles.accountId, accountId),
            ),
          ),
        ),
      );
    rank = Number(ahead?.count ?? 0) + 1;
  }
  return {
    season,
    rating: profile.rating,
    peakRating: profile.peakRating,
    games: profile.games,
    wins: profile.wins,
    losses: profile.losses,
    rank,
    provisional: profile.games < PROVISIONAL_GAMES,
  };
}

export interface GetUserStatsInput {
  readonly accountId: string;
  /** Current UTC season (`YYYY-MM`) for the Ranked summary. */
  readonly season: string;
}

/** Personal all-time summary: W/L by mode, streak, current-season Ranked standing and top decks. */
export async function getUserStats(
  db: UserStatsDb,
  input: GetUserStatsInput,
): Promise<UserStatsResponse> {
  const [rows, ranked] = await Promise.all([
    db.select(historyColumns).from(matchHistory).where(accountMembership(input.accountId)),
    getRankedStanding(db, input.accountId, input.season),
  ]);
  const matches = rows.map(recordFromRow);
  return projectUserStats({
    summary: summarizeAccountMatches(matches, input.accountId),
    streak: streakForAccount(matches, input.accountId),
    topDecks: topDecksForAccount(matches, input.accountId, ME_TOP_DECKS_LIMIT),
    ranked,
  });
}

export interface ListUserMatchesInput {
  readonly accountId: string;
  readonly mode: UserMatchModeFilter;
  readonly range: PeriodRange;
  readonly cursor: MatchCursor | null;
  readonly limit: number;
}

/** Keyset page (`finished_at desc, match_id desc`) of the viewer's matches. */
export async function listUserMatches(
  db: UserStatsDb,
  input: ListUserMatchesInput,
): Promise<UserMatchesPage> {
  const conditions: SQL[] = [accountMembership(input.accountId)];
  if (input.mode !== "all") conditions.push(eq(matchHistory.mode, input.mode));
  if (input.range.startMs !== null) {
    conditions.push(gte(matchHistory.finishedAt, new Date(input.range.startMs)));
  }
  if (input.range.endMs !== null) {
    conditions.push(lte(matchHistory.finishedAt, new Date(input.range.endMs)));
  }
  if (input.cursor !== null) {
    validateMatchCursor(input.cursor);
    const cursorDate = new Date(input.cursor.finishedAt);
    conditions.push(
      or(
        lt(matchHistory.finishedAt, cursorDate),
        and(
          eq(matchHistory.finishedAt, cursorDate),
          sql`${matchHistory.matchId} < ${input.cursor.matchId}::uuid`,
        ),
      )!,
    );
  }

  const rows = await joinedHistoryQuery(db, input.accountId)
    .where(and(...conditions))
    .orderBy(desc(matchHistory.finishedAt), desc(matchHistory.matchId))
    .limit(input.limit + 1);
  const hasMore = rows.length > input.limit;
  const pageRows = hasMore ? rows.slice(0, input.limit) : rows;
  const last = pageRows[pageRows.length - 1];
  return {
    items: pageRows.map((row) => projectRowItem(row, input.accountId)),
    nextCursor:
      hasMore && last !== undefined
        ? encodeMatchCursor({ finishedAt: last.finishedAt.getTime(), matchId: last.matchId })
        : null,
  };
}

export interface GetUserMatchDetailInput {
  readonly accountId: string;
  readonly matchId: string;
}

/**
 * Participant-only detail for one match: `null` when the match does not exist
 * or the account did not play in it (the route maps both to 404).
 */
export async function getUserMatchDetail(
  db: UserStatsDb,
  input: GetUserMatchDetailInput,
): Promise<UserMatchDetail | null> {
  const [row] = await joinedHistoryQuery(db, input.accountId)
    .where(and(eq(matchHistory.matchId, input.matchId), accountMembership(input.accountId)))
    .limit(1);
  if (row === undefined) return null;
  const detail = projectUserMatchDetail({
    record: recordFromRow(row),
    accountId: input.accountId,
    opponentDisplayName: row.opponentDisplayName,
    rankedRatings: rankedRatingsFromRow(row),
  });
  if (detail === null) throw new Error("User match row does not include the viewer account");
  return detail;
}
