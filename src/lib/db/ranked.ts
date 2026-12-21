/**
 * Repositório Ranked (F8, #1008) sobre `ranked_profiles`/`ranked_matches`.
 * Recebe o `db` como argumento (roda em `pnpm test:db`). O resultado de uma
 * partida é aplicado numa única transação: advisory lock pelo `match_id`,
 * linhas de perfil do mês UTC com `FOR UPDATE` em ordem determinística (sem
 * deadlock), insert do registro com `match_id` como PK (idempotência) e update
 * dos dois perfis. Repetir o mesmo `match_id` devolve `applied: false` sem
 * mexer em rating nem criar linha de temporada nova.
 */
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  BASE_RATING,
  applyRankedOutcome,
  freshRankedProfile,
  seasonFor,
  type RankedMatchFilter,
  type RankedMatchInput,
  type RankedMatchRecord,
  type RankedMatchResult,
  type RankedProfile,
} from "@/lib/sim/online";
import { rankedMatches, rankedProfiles } from "./schema";

export type RankedDb = NodePgDatabase<Record<string, unknown>>;

type ProfileRow = typeof rankedProfiles.$inferSelect;
type MatchRow = typeof rankedMatches.$inferSelect;

function profileFromRow(row: ProfileRow): RankedProfile {
  return {
    accountId: row.accountId,
    season: row.season,
    rating: row.rating,
    peakRating: row.peakRating,
    games: row.games,
    wins: row.wins,
    losses: row.losses,
  };
}

function matchFromRow(row: MatchRow): RankedMatchRecord {
  return {
    matchId: row.matchId,
    season: row.season,
    accountP1: row.accountP1,
    accountP2: row.accountP2,
    winnerSeat: row.winnerSeat === "p2" ? "p2" : "p1",
    winnerAccountId: row.winnerAccountId,
    reason: row.reason === "victory" ? "victory" : "concede",
    p1RatingBefore: row.p1RatingBefore,
    p1RatingAfter: row.p1RatingAfter,
    p2RatingBefore: row.p2RatingBefore,
    p2RatingAfter: row.p2RatingAfter,
    createdAt: row.createdAt.getTime(),
  };
}

function clampLimit(limit: number | undefined, fallback = 100): number {
  if (limit === undefined || !Number.isFinite(limit)) return fallback;
  return Math.min(500, Math.max(0, Math.trunc(limit)));
}

/** Reads one account's profile for a season, or `null` before its first finished match. */
export async function getRankedProfile(
  db: RankedDb,
  accountId: string,
  season: string,
): Promise<RankedProfile | null> {
  const [row] = await db
    .select()
    .from(rankedProfiles)
    .where(and(eq(rankedProfiles.accountId, accountId), eq(rankedProfiles.season, season)));
  return row === undefined ? null : profileFromRow(row);
}

/**
 * Applies one finished Ranked match exactly once. Idempotent by `matchId`:
 * a second call returns `applied: false` with the original match record and
 * current profiles for that match's season.
 */
export async function recordRankedMatch(
  db: RankedDb,
  input: RankedMatchInput,
): Promise<RankedMatchResult> {
  if (input.accountP1 === input.accountP2) {
    throw new Error("Ranked match needs two different accounts");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.matchId}))`);
    const [existingRow] = await tx
      .select()
      .from(rankedMatches)
      .where(eq(rankedMatches.matchId, input.matchId));
    if (existingRow !== undefined) {
      const match = matchFromRow(existingRow);
      const [p1Row] = await tx
        .select()
        .from(rankedProfiles)
        .where(
          and(
            eq(rankedProfiles.accountId, match.accountP1),
            eq(rankedProfiles.season, match.season),
          ),
        );
      const [p2Row] = await tx
        .select()
        .from(rankedProfiles)
        .where(
          and(
            eq(rankedProfiles.accountId, match.accountP2),
            eq(rankedProfiles.season, match.season),
          ),
        );
      return {
        applied: false,
        match,
        p1:
          p1Row === undefined
            ? freshRankedProfile(match.accountP1, match.season)
            : profileFromRow(p1Row),
        p2:
          p2Row === undefined
            ? freshRankedProfile(match.accountP2, match.season)
            : profileFromRow(p2Row),
      };
    }

    const season = seasonFor(input.now);
    const now = new Date(input.now);
    const accounts = [input.accountP1, input.accountP2].sort();
    for (const accountId of accounts) {
      await tx
        .insert(rankedProfiles)
        .values({
          accountId,
          season,
          rating: BASE_RATING,
          peakRating: BASE_RATING,
          games: 0,
          wins: 0,
          losses: 0,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
    }
    const rows = await tx
      .select()
      .from(rankedProfiles)
      .where(and(eq(rankedProfiles.season, season), inArray(rankedProfiles.accountId, accounts)))
      .orderBy(asc(rankedProfiles.accountId))
      .for("update");
    const byAccount = new Map(rows.map((row) => [row.accountId, profileFromRow(row)]));
    const p1Before = byAccount.get(input.accountP1) ?? freshRankedProfile(input.accountP1, season);
    const p2Before = byAccount.get(input.accountP2) ?? freshRankedProfile(input.accountP2, season);
    const { p1, p2 } = applyRankedOutcome(p1Before, p2Before, input.winnerSeat);

    for (const profile of [p1, p2]) {
      await tx
        .update(rankedProfiles)
        .set({
          rating: profile.rating,
          peakRating: profile.peakRating,
          games: profile.games,
          wins: profile.wins,
          losses: profile.losses,
          updatedAt: now,
        })
        .where(
          and(eq(rankedProfiles.accountId, profile.accountId), eq(rankedProfiles.season, season)),
        );
    }
    const [inserted] = await tx
      .insert(rankedMatches)
      .values({
        matchId: input.matchId,
        season,
        accountP1: input.accountP1,
        accountP2: input.accountP2,
        winnerSeat: input.winnerSeat,
        winnerAccountId: input.winnerSeat === "p1" ? input.accountP1 : input.accountP2,
        reason: input.reason,
        p1RatingBefore: p1Before.rating,
        p1RatingAfter: p1.rating,
        p2RatingBefore: p2Before.rating,
        p2RatingAfter: p2.rating,
        createdAt: now,
      })
      .returning();
    return { applied: true, match: matchFromRow(inserted!), p1, p2 };
  });
}

/** One finished ranked match record by id (rehydration of the result screen). */
export async function getRankedMatch(
  db: RankedDb,
  matchId: string,
): Promise<RankedMatchRecord | null> {
  const [row] = await db.select().from(rankedMatches).where(eq(rankedMatches.matchId, matchId));
  return row === undefined ? null : matchFromRow(row);
}

/** Season leaderboard: rating desc, games desc, account id asc. */
export async function listRankedLeaderboard(
  db: RankedDb,
  season: string,
  limit?: number,
): Promise<RankedProfile[]> {
  const rows = await db
    .select()
    .from(rankedProfiles)
    .where(eq(rankedProfiles.season, season))
    .orderBy(desc(rankedProfiles.rating), desc(rankedProfiles.games), asc(rankedProfiles.accountId))
    .limit(clampLimit(limit));
  return rows.map(profileFromRow);
}

/** Ranked match history (newest first), optionally filtered by season/account. */
export async function listRankedMatches(
  db: RankedDb,
  filter: RankedMatchFilter = {},
): Promise<RankedMatchRecord[]> {
  const conditions = [];
  if (filter.season !== undefined) conditions.push(eq(rankedMatches.season, filter.season));
  if (filter.accountId !== undefined) {
    conditions.push(
      or(
        eq(rankedMatches.accountP1, filter.accountId),
        eq(rankedMatches.accountP2, filter.accountId),
      )!,
    );
  }
  const query = db
    .select()
    .from(rankedMatches)
    .where(conditions.length === 0 ? undefined : and(...conditions))
    .orderBy(desc(rankedMatches.createdAt), asc(rankedMatches.matchId))
    .limit(clampLimit(filter.limit));
  const rows = await query;
  return rows.map(matchFromRow);
}
