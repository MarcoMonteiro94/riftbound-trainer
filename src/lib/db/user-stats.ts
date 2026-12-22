/**
 * Repositório das APIs do próprio usuário (#1100, #1310) sobre
 * `match_history`, `ranked_profiles`, `ranked_matches`, `profiles.display_name`
 * e `decks`. Recebe o `db` como argumento (roda em `pnpm test:db`). A conta vem
 * sempre da sessão no handler; toda consulta filtra por ela. Nenhuma projeção
 * carrega e-mail, account UUID, deck list/mão do oponente, log ou intents; o
 * oponente traz só display name/Legend (ou `null` quando a conta foi apagada).
 *
 * Orçamento de consultas (#1310): `/api/me/stats` no máximo 3 (histórico,
 * standing/perfil Ranked e pontos do ladder), `/api/me/matches` 1 e
 * `/api/me/matches/[id]` no máximo 2, mesmo com 300 partidas na conta.
 */
import { and, desc, eq, gte, lt, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  encodeMatchCursor,
  validateMatchCursor,
  type MatchCursor,
  type PeriodRange,
  type StatsDeckSource,
  type StatsMatchRecord,
} from "@/lib/stats";
import {
  ME_SEASON_ALL,
  playerDisplayName,
  projectUserMatchDetail,
  projectUserMatchItem,
  projectUserStats,
  resolvePreviousSeason,
  type RankedRatingSnapshot,
  type UserMatchDetail,
  type UserMatchItem,
  type UserMatchModeFilter,
  type UserMatchesPage,
  type UserRankedProfileWithPosition,
  type UserSeasonPointInput,
  type UserStatsResponse,
} from "@/lib/me-stats";
import { rankedPositionSql } from "./leaderboard";
import { decks, matchHistory, personas, profiles, rankedMatches } from "./schema";
import { isMissingPersonaSchemaError } from "./schema-compat";

export type UserStatsDb = NodePgDatabase<Record<string, unknown>>;

const baseHistoryColumns = {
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

/** Lista precisa só de score/turnos/marcador; mãos e battlefields ficam para o detalhe. */
const listHistoryColumns = {
  ...baseHistoryColumns,
  turns: matchHistory.turns,
  p1Score: matchHistory.p1Score,
  p2Score: matchHistory.p2Score,
  detailsRecordedAt: matchHistory.detailsRecordedAt,
} as const;

const detailHistoryColumns = {
  ...listHistoryColumns,
  firstPlayer: matchHistory.firstPlayer,
  p1Battlefield: matchHistory.p1Battlefield,
  p2Battlefield: matchHistory.p2Battlefield,
  p1OpeningHand: matchHistory.p1OpeningHand,
  p2OpeningHand: matchHistory.p2OpeningHand,
  p1MulliganReturned: matchHistory.p1MulliganReturned,
  p2MulliganReturned: matchHistory.p2MulliganReturned,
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
  readonly winnerAccountId: string | null;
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

interface ListHistoryRowShape extends HistoryRowShape {
  readonly turns: number | null;
  readonly p1Score: number | null;
  readonly p2Score: number | null;
  readonly detailsRecordedAt: Date | null;
}

interface RankedHistoryColumns {
  readonly p1RankedBefore: number | null;
  readonly p1RankedAfter: number | null;
  readonly p2RankedBefore: number | null;
  readonly p2RankedAfter: number | null;
}

interface OpponentProfileColumns {
  readonly opponentProfileId: string | null;
  readonly opponentDisplayName: string | null;
  readonly opponentPersonaId: string | null;
  readonly opponentPersonaNick: string | null;
}

interface ListJoinedHistoryRow
  extends ListHistoryRowShape, RankedHistoryColumns, OpponentProfileColumns {}

interface DetailJoinedHistoryRow extends ListJoinedHistoryRow {
  readonly firstPlayer: string | null;
  readonly p1Battlefield: string | null;
  readonly p2Battlefield: string | null;
  readonly p1OpeningHand: readonly string[] | null;
  readonly p2OpeningHand: readonly string[] | null;
  readonly p1MulliganReturned: readonly string[] | null;
  readonly p2MulliganReturned: readonly string[] | null;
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

function rankedRatingsFromRow(row: RankedHistoryColumns): RankedRatingSnapshot | null {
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

function joinedListQuery(db: UserStatsDb, accountId: string) {
  const opponentProfile = alias(profiles, "opponent_profile");
  const opponentPersona = alias(personas, "opponent_persona");
  const opponentPersonaId = sql<
    string | null
  >`case when ${matchHistory.p1AccountId} = ${accountId}::uuid then ${matchHistory.p2PersonaId} else ${matchHistory.p1PersonaId} end`;
  return db
    .select({
      ...listHistoryColumns,
      opponentProfileId: opponentProfile.id,
      opponentDisplayName: opponentProfile.displayName,
      opponentPersonaId: opponentPersona.id,
      opponentPersonaNick: opponentPersona.nick,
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
    .leftJoin(opponentPersona, sql`${opponentPersona.id} = ${opponentPersonaId}`)
    .leftJoin(rankedMatches, eq(rankedMatches.matchId, matchHistory.matchId));
}

function joinedListQueryLegacy(db: UserStatsDb, accountId: string) {
  const opponentProfile = alias(profiles, "opponent_profile");
  return db
    .select({
      ...listHistoryColumns,
      opponentProfileId: opponentProfile.id,
      opponentDisplayName: opponentProfile.displayName,
      opponentPersonaId: sql<string | null>`null`,
      opponentPersonaNick: sql<string | null>`null`,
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

function joinedDetailQuery(db: UserStatsDb, accountId: string) {
  const opponentProfile = alias(profiles, "opponent_profile");
  const opponentPersona = alias(personas, "opponent_persona");
  const opponentPersonaId = sql<
    string | null
  >`case when ${matchHistory.p1AccountId} = ${accountId}::uuid then ${matchHistory.p2PersonaId} else ${matchHistory.p1PersonaId} end`;
  return db
    .select({
      ...detailHistoryColumns,
      opponentProfileId: opponentProfile.id,
      opponentDisplayName: opponentProfile.displayName,
      opponentPersonaId: opponentPersona.id,
      opponentPersonaNick: opponentPersona.nick,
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
    .leftJoin(opponentPersona, sql`${opponentPersona.id} = ${opponentPersonaId}`)
    .leftJoin(rankedMatches, eq(rankedMatches.matchId, matchHistory.matchId));
}

function joinedDetailQueryLegacy(db: UserStatsDb, accountId: string) {
  const opponentProfile = alias(profiles, "opponent_profile");
  return db
    .select({
      ...detailHistoryColumns,
      opponentProfileId: opponentProfile.id,
      opponentDisplayName: opponentProfile.displayName,
      opponentPersonaId: sql<string | null>`null`,
      opponentPersonaNick: sql<string | null>`null`,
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

function opponentNameFromColumns(row: OpponentProfileColumns): string | null {
  if (row.opponentPersonaId !== null) {
    return row.opponentPersonaNick ?? "";
  }
  if (row.opponentProfileId === null) return null;
  return row.opponentDisplayName ?? "";
}

function accountMembership(accountId: string): SQL {
  return or(eq(matchHistory.p1AccountId, accountId), eq(matchHistory.p2AccountId, accountId))!;
}

function projectRowItem(row: ListJoinedHistoryRow, accountId: string): UserMatchItem {
  const item = projectUserMatchItem({
    record: recordFromRow(row),
    accountId,
    opponentDisplayName: opponentNameFromColumns(row),
    rankedRatings: rankedRatingsFromRow(row),
    turns: row.turns,
    p1Score: row.p1Score,
    p2Score: row.p2Score,
    detailsRecorded: row.detailsRecordedAt !== null,
  });
  if (item === null) throw new Error("User match row does not include the viewer account");
  return item;
}

interface RawLadderRow {
  readonly season: string;
  readonly rating: number;
  readonly peak_rating: number;
  readonly games: number;
  readonly wins: number;
  readonly losses: number;
  readonly position: number;
}

async function loadRankedProfiles(
  db: UserStatsDb,
  accountId: string,
  seasons: readonly string[],
): Promise<Map<string, UserRankedProfileWithPosition>> {
  const result = new Map<string, UserRankedProfileWithPosition>();
  if (seasons.length === 0) return result;
  const seasonList = sql.join(
    seasons.map((season) => sql`${season}`),
    sql`, `,
  );
  const rows = await db.execute(sql`
    with ladder as (
      select
        rp.season,
        rp.account_id,
        rp.rating,
        rp.peak_rating,
        rp.games,
        rp.wins,
        rp.losses,
        ${rankedPositionSql(sql`rp.rating`, sql`rp.season`)} as position
      from ranked_profiles rp
      where rp.season in (${seasonList}) and rp.games > 0
    )
    select season, rating, peak_rating, games, wins, losses, position
    from ladder
    where account_id = ${accountId}::uuid
  `);
  for (const raw of resultRows<RawLadderRow>(rows)) {
    result.set(String(raw.season), {
      season: String(raw.season),
      rating: Number(raw.rating),
      peakRating: Number(raw.peak_rating),
      games: Number(raw.games),
      wins: Number(raw.wins),
      losses: Number(raw.losses),
      position: Number(raw.position),
    });
  }
  return result;
}

interface RawPointRow {
  readonly match_id: string;
  readonly season: string;
  readonly date: Date | string;
  readonly win: boolean;
  readonly before: number;
  readonly after: number;
  readonly your_legend: string | null;
  readonly opponent_legend: string | null;
  readonly opponent_profile_id: string | null;
  readonly opponent_name: string | null;
}

function resultRows<T>(result: { rows: readonly unknown[] }): T[] {
  return result.rows as unknown as T[];
}

function seasonPointRows(
  rows: readonly RawPointRow[],
  withPersona: boolean,
): UserSeasonPointInput[] {
  return rows.map((row) => {
    const date = row.date instanceof Date ? row.date.getTime() : new Date(row.date).getTime();
    const personaNick = withPersona
      ? (row as RawPointRow & { readonly opponent_persona_nick?: string | null })
          .opponent_persona_nick
      : null;
    const personaId = withPersona
      ? (row as RawPointRow & { readonly opponent_persona_id?: string | null }).opponent_persona_id
      : null;
    const opponentName =
      personaId !== null && personaId !== undefined
        ? playerDisplayName(personaNick)
        : row.opponent_profile_id === null || row.opponent_profile_id === undefined
          ? null
          : playerDisplayName(row.opponent_name);
    return {
      id: String(row.match_id),
      season: String(row.season),
      date,
      before: Number(row.before),
      after: Number(row.after),
      result: row.win ? "win" : "loss",
      yourLegend: row.your_legend,
      opponentLegend: row.opponent_legend,
      opponentName,
    };
  });
}

async function loadSeasonPoints(
  db: UserStatsDb,
  accountId: string,
  season: string,
): Promise<UserSeasonPointInput[]> {
  const seasonFilter = season === ME_SEASON_ALL ? sql`` : sql`and rm.season = ${season}`;
  try {
    const result = await db.execute(sql`
      select
        rm.match_id,
        rm.season,
        coalesce(mh.finished_at, rm.created_at) as date,
        (rm.winner_account_id = ${accountId}::uuid) as win,
        case when rm.account_p1 = ${accountId}::uuid then rm.p1_rating_before else rm.p2_rating_before end as before,
        case when rm.account_p1 = ${accountId}::uuid then rm.p1_rating_after else rm.p2_rating_after end as after,
        case when rm.account_p1 = ${accountId}::uuid then mh.p1_legend else mh.p2_legend end as your_legend,
        case when rm.account_p1 = ${accountId}::uuid then mh.p2_legend else mh.p1_legend end as opponent_legend,
        opp.id as opponent_profile_id,
        opp.display_name as opponent_name,
        pp.id as opponent_persona_id,
        pp.nick as opponent_persona_nick
      from ranked_matches rm
      left join match_history mh on mh.match_id = rm.match_id
      left join profiles opp
        on opp.id = case when rm.account_p1 = ${accountId}::uuid then rm.account_p2 else rm.account_p1 end
      left join personas pp
        on pp.ranked_id = case when rm.account_p1 = ${accountId}::uuid then rm.account_p2 else rm.account_p1 end
      where (rm.account_p1 = ${accountId}::uuid or rm.account_p2 = ${accountId}::uuid)
        ${seasonFilter}
      order by date asc, rm.match_id asc
    `);
    return seasonPointRows(resultRows<RawPointRow>(result), true);
  } catch (error) {
    if (!isMissingPersonaSchemaError(error)) throw error;
    const result = await db.execute(sql`
      select
        rm.match_id,
        rm.season,
        coalesce(mh.finished_at, rm.created_at) as date,
        (rm.winner_account_id = ${accountId}::uuid) as win,
        case when rm.account_p1 = ${accountId}::uuid then rm.p1_rating_before else rm.p2_rating_before end as before,
        case when rm.account_p1 = ${accountId}::uuid then rm.p1_rating_after else rm.p2_rating_after end as after,
        case when rm.account_p1 = ${accountId}::uuid then mh.p1_legend else mh.p2_legend end as your_legend,
        case when rm.account_p1 = ${accountId}::uuid then mh.p2_legend else mh.p1_legend end as opponent_legend,
        opp.id as opponent_profile_id,
        opp.display_name as opponent_name
      from ranked_matches rm
      left join match_history mh on mh.match_id = rm.match_id
      left join profiles opp
        on opp.id = case when rm.account_p1 = ${accountId}::uuid then rm.account_p2 else rm.account_p1 end
      where (rm.account_p1 = ${accountId}::uuid or rm.account_p2 = ${accountId}::uuid)
        ${seasonFilter}
      order by date asc, rm.match_id asc
    `);
    return seasonPointRows(resultRows<RawPointRow>(result), false);
  }
}

export interface GetUserStatsInput {
  readonly accountId: string;
  readonly mode: UserMatchModeFilter;
  /** `all` ou `YYYY-MM`; o handler já resolveu o default (temporada corrente). */
  readonly season: string;
  readonly currentSeason: string;
}

/** Personal stats for the requested season/mode plus legacy all-time fields. */
export async function getUserStats(
  db: UserStatsDb,
  input: GetUserStatsInput,
): Promise<UserStatsResponse> {
  const rows = await db
    .select(baseHistoryColumns)
    .from(matchHistory)
    .where(accountMembership(input.accountId));
  const matches = rows.map(recordFromRow);

  const rankedSeason = input.season === ME_SEASON_ALL ? input.currentSeason : input.season;
  const previousSeason = resolvePreviousSeason(
    matches,
    input.accountId,
    input.mode,
    input.currentSeason,
  );
  const seasonsToRank = [
    ...new Set(
      previousSeason === null || previousSeason === rankedSeason
        ? [rankedSeason]
        : [rankedSeason, previousSeason],
    ),
  ];
  const [rankedBySeason, points] = await Promise.all([
    loadRankedProfiles(db, input.accountId, seasonsToRank),
    input.mode === "casual"
      ? Promise.resolve<UserSeasonPointInput[]>([])
      : loadSeasonPoints(db, input.accountId, input.season),
  ]);

  return projectUserStats({
    accountId: input.accountId,
    mode: input.mode,
    season: input.season,
    currentSeason: input.currentSeason,
    matches,
    ranked: rankedBySeason.get(rankedSeason) ?? null,
    previousRanked: previousSeason === null ? null : (rankedBySeason.get(previousSeason) ?? null),
    previousSeason,
    points,
  });
}

export interface ListUserMatchesInput {
  readonly accountId: string;
  readonly mode: UserMatchModeFilter;
  /** Janela por data (`7d`/`30d`); `all` não limita. */
  readonly range: PeriodRange;
  /** Temporada gravada na partida (`match_history.season`), ou `null`. */
  readonly season: string | null;
  readonly legend: string | null;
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
  if (input.season !== null) conditions.push(eq(matchHistory.season, input.season));
  if (input.legend !== null) {
    conditions.push(
      or(
        and(eq(matchHistory.p1AccountId, input.accountId), eq(matchHistory.p1Legend, input.legend)),
        and(eq(matchHistory.p2AccountId, input.accountId), eq(matchHistory.p2Legend, input.legend)),
      )!,
    );
  }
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

  let rows: ListJoinedHistoryRow[];
  try {
    rows = (await joinedListQuery(db, input.accountId)
      .where(and(...conditions))
      .orderBy(desc(matchHistory.finishedAt), desc(matchHistory.matchId))
      .limit(input.limit + 1)) as unknown as ListJoinedHistoryRow[];
  } catch (error) {
    if (!isMissingPersonaSchemaError(error)) throw error;
    rows = (await joinedListQueryLegacy(db, input.accountId)
      .where(and(...conditions))
      .orderBy(desc(matchHistory.finishedAt), desc(matchHistory.matchId))
      .limit(input.limit + 1)) as unknown as ListJoinedHistoryRow[];
  }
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
  let rows: DetailJoinedHistoryRow[];
  try {
    rows = (await joinedDetailQuery(db, input.accountId)
      .where(and(eq(matchHistory.matchId, input.matchId), accountMembership(input.accountId)))
      .limit(1)) as unknown as DetailJoinedHistoryRow[];
  } catch (error) {
    if (!isMissingPersonaSchemaError(error)) throw error;
    rows = (await joinedDetailQueryLegacy(db, input.accountId)
      .where(and(eq(matchHistory.matchId, input.matchId), accountMembership(input.accountId)))
      .limit(1)) as unknown as DetailJoinedHistoryRow[];
  }
  const row = rows[0];
  if (row === undefined) return null;
  const record = recordFromRow(row);

  let savedDeckExists: boolean | null = null;
  const ownDeck =
    record.p1AccountId === input.accountId
      ? record.p1Deck
      : record.p2AccountId === input.accountId
        ? record.p2Deck
        : null;
  if (ownDeck !== null && ownDeck.source === "saved" && ownDeck.deckId !== null) {
    const [existing] = await db
      .select({ id: decks.id })
      .from(decks)
      .where(eq(decks.id, ownDeck.deckId))
      .limit(1);
    savedDeckExists = existing !== undefined;
  }

  const detail = projectUserMatchDetail({
    record,
    accountId: input.accountId,
    opponentDisplayName: opponentNameFromColumns(row),
    rankedRatings: rankedRatingsFromRow(row),
    turns: row.turns,
    p1Score: row.p1Score,
    p2Score: row.p2Score,
    detailsRecorded: row.detailsRecordedAt !== null,
    firstPlayer: row.firstPlayer === "p1" || row.firstPlayer === "p2" ? row.firstPlayer : null,
    p1Battlefield: row.p1Battlefield,
    p2Battlefield: row.p2Battlefield,
    p1OpeningHand: row.p1OpeningHand,
    p2OpeningHand: row.p2OpeningHand,
    p1MulliganReturned: row.p1MulliganReturned,
    p2MulliganReturned: row.p2MulliganReturned,
    savedDeckExists,
  });
  if (detail === null) throw new Error("User match row does not include the viewer account");
  return detail;
}
