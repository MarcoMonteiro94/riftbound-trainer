/**
 * Repositório do leaderboard Ranked (S4, #1048) sobre `ranked_profiles` +
 * `ranked_matches` + join `profiles.display_name`.
 *
 * Projeção explícita: email, UUID e colunas privadas nunca saem na resposta
 * pública; `account_id` só é usado no desempate (ordem determinística) e para
 * localizar a linha "Your rank" do usuário da sessão. Temporada = mês UTC.
 */
import { and, asc, desc, eq, gt, lt, or, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
  toLeaderboardEntry,
  type LeaderboardEntry,
  type LeaderboardPayload,
  type LeaderboardRow,
} from "@/lib/leaderboard";
import { SEASON_PATTERN } from "@/lib/sim/online/ranked";
import { readSequential } from "./read";
import { profiles, rankedMatches, rankedProfiles } from "./schema";

export type LeaderboardDb = PostgresJsDatabase<Record<string, unknown>>;

export interface LeaderboardQueryInput {
  readonly season: string;
  readonly currentSeason: string;
  readonly limit: number;
  readonly viewerAccountId?: string | null;
}

const rowSelection = {
  accountId: rankedProfiles.accountId,
  displayName: profiles.displayName,
  rating: rankedProfiles.rating,
  peakRating: rankedProfiles.peakRating,
  games: rankedProfiles.games,
  wins: rankedProfiles.wins,
  losses: rankedProfiles.losses,
} as const;

async function listTopRows(
  db: LeaderboardDb,
  season: string,
  limit: number,
): Promise<LeaderboardRow[]> {
  return db
    .select(rowSelection)
    .from(rankedProfiles)
    .leftJoin(profiles, eq(profiles.id, rankedProfiles.accountId))
    .where(and(eq(rankedProfiles.season, season), gt(rankedProfiles.games, 0)))
    .orderBy(desc(rankedProfiles.rating), desc(rankedProfiles.games), asc(rankedProfiles.accountId))
    .limit(limit);
}

async function getViewerRow(
  db: LeaderboardDb,
  season: string,
  accountId: string,
): Promise<LeaderboardRow | null> {
  const [row] = await db
    .select(rowSelection)
    .from(rankedProfiles)
    .leftJoin(profiles, eq(profiles.id, rankedProfiles.accountId))
    .where(
      and(
        eq(rankedProfiles.season, season),
        eq(rankedProfiles.accountId, accountId),
        gt(rankedProfiles.games, 0),
      ),
    )
    .limit(1);
  return row ?? null;
}

async function countRowsAhead(
  db: LeaderboardDb,
  season: string,
  viewer: LeaderboardRow,
): Promise<number> {
  const [result] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(rankedProfiles)
    .where(
      and(
        eq(rankedProfiles.season, season),
        gt(rankedProfiles.games, 0),
        or(
          gt(rankedProfiles.rating, viewer.rating),
          and(eq(rankedProfiles.rating, viewer.rating), gt(rankedProfiles.games, viewer.games)),
          and(
            eq(rankedProfiles.rating, viewer.rating),
            eq(rankedProfiles.games, viewer.games),
            lt(rankedProfiles.accountId, viewer.accountId),
          ),
        ),
      ),
    );
  return result?.count ?? 0;
}

/** Seasons with ranked data plus the current and selected seasons, newest first. */
export async function listLeaderboardSeasons(
  db: LeaderboardDb,
  selectedSeason: string,
  currentSeason: string,
): Promise<string[]> {
  const [profileSeasons, matchSeasons] = await readSequential([
    () => db.selectDistinct({ season: rankedProfiles.season }).from(rankedProfiles),
    () => db.selectDistinct({ season: rankedMatches.season }).from(rankedMatches),
  ]);
  const seasons = new Set<string>([currentSeason, selectedSeason]);
  for (const row of [...profileSeasons, ...matchSeasons]) {
    if (SEASON_PATTERN.test(row.season)) seasons.add(row.season);
  }
  return [...seasons].sort().reverse();
}

/**
 * Public leaderboard for one season: top `limit` entries plus the signed-in
 * viewer's own rank/stats (or `null` when the viewer has no ranked games).
 */
export async function getRankedLeaderboard(
  db: LeaderboardDb,
  input: LeaderboardQueryInput,
): Promise<LeaderboardPayload> {
  const viewerAccountId = input.viewerAccountId ?? null;
  const [rows, seasons, viewerRow] = await readSequential([
    () => listTopRows(db, input.season, input.limit),
    () => listLeaderboardSeasons(db, input.season, input.currentSeason),
    () =>
      viewerAccountId === null
        ? Promise.resolve(null)
        : getViewerRow(db, input.season, viewerAccountId),
  ]);
  const entries: LeaderboardEntry[] = rows.map((row, index) => toLeaderboardEntry(row, index + 1));
  let me: LeaderboardEntry | null = null;
  if (viewerRow !== null) {
    const ahead = await countRowsAhead(db, input.season, viewerRow);
    me = toLeaderboardEntry(viewerRow, ahead + 1);
  }
  return {
    season: input.season,
    currentSeason: input.currentSeason,
    seasons,
    entries,
    me,
  };
}
