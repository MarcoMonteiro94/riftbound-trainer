/**
 * Repositório do leaderboard Ranked (S4, #1048) sobre `ranked_profiles` +
 * `ranked_matches` + join `profiles.display_name`.
 *
 * Projeção explícita: email, UUID e colunas privadas nunca saem na resposta
 * pública; `account_id` só é usado no desempate (ordem determinística) e para
 * localizar a linha "Your rank" do usuário da sessão. Temporada = mês UTC.
 *
 * Top rows, temporadas disponíveis e a posição do viewer saem de uma única
 * query/round-trip (#1111): quatro round-trips sequenciais estouravam o
 * deadline SSR de 4 s do `readWithDeadline` (#1062); a query única segue
 * barata com o pool `pg` max 10 (#1135).
 */
import { sql, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  toLeaderboardEntry,
  type LeaderboardEntry,
  type LeaderboardPayload,
  type LeaderboardRow,
} from "@/lib/leaderboard";
import { SEASON_PATTERN } from "@/lib/sim/online/ranked";
import { isMissingPersonaSchemaError } from "./schema-compat";

export type LeaderboardDb = NodePgDatabase<Record<string, unknown>>;

/**
 * Expressão SQL da posição no ladder, compartilhada entre o leaderboard
 * (#1299) e o perfil (#1310): empate de pontos divide a posição (`rank()` por
 * rating desc), então as duas telas nunca divergem. `partition` separa
 * temporadas quando a consulta lê mais de uma.
 */
export function rankedPositionSql(rating: SQL, partition?: SQL): SQL<number> {
  return partition === undefined
    ? sql<number>`(rank() over (order by ${rating} desc))::int`
    : sql<number>`(rank() over (partition by ${partition} order by ${rating} desc))::int`;
}

export interface LeaderboardQueryInput {
  readonly season: string;
  readonly currentSeason: string;
  readonly limit: number;
  readonly viewerAccountId?: string | null;
  /** Filtro só do admin: exclui personas e partidas com persona. */
  readonly peopleOnly?: boolean;
}

interface RawLeaderboardRow {
  readonly accountId?: unknown;
  readonly displayName?: unknown;
  readonly rating?: unknown;
  readonly peakRating?: unknown;
  readonly games?: unknown;
  readonly wins?: unknown;
  readonly losses?: unknown;
  readonly legend?: unknown;
  readonly lastMatchAt?: unknown;
  readonly rank?: unknown;
}

interface LeaderboardDataRow {
  readonly entries?: unknown;
  readonly seasons?: unknown;
  readonly viewer?: unknown;
  readonly ahead?: unknown;
  readonly players?: unknown;
}

function toNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function rowFromRaw(raw: RawLeaderboardRow): LeaderboardRow {
  return {
    accountId: String(raw.accountId ?? ""),
    displayName: typeof raw.displayName === "string" ? raw.displayName : null,
    rating: toNumber(raw.rating),
    peakRating: toNumber(raw.peakRating),
    games: toNumber(raw.games),
    wins: toNumber(raw.wins),
    losses: toNumber(raw.losses),
    legend: toNullableString(raw.legend),
    lastMatchAt: toNullableString(raw.lastMatchAt),
  };
}

function entryFromRaw(raw: RawLeaderboardRow): LeaderboardEntry {
  return toLeaderboardEntry(rowFromRaw(raw), toNumber(raw.rank));
}

interface LeaderboardSqlOptions {
  readonly personaSchema: boolean;
  readonly peopleOnly: boolean;
}

function buildLeaderboardSql(input: LeaderboardQueryInput, options: LeaderboardSqlOptions): SQL {
  const viewerAccountId = input.viewerAccountId ?? null;
  const { personaSchema, peopleOnly } = options;
  const personaSelectedJoin = personaSchema
    ? sql`left join personas ps on ps.ranked_id = rp.account_id`
    : sql``;
  const personaSelectedFilter = personaSchema && peopleOnly ? sql`and ps.id is null` : sql``;
  const peopleOnlyHistoryFilter =
    personaSchema && peopleOnly ? sql`and p1_persona_id is null and p2_persona_id is null` : sql``;
  const personaMatchAccounts =
    personaSchema && !peopleOnly
      ? sql`
  union all
  select ps.ranked_id as account_id, m.p1_legend as legend, m.finished_at
  from match_history m
  join personas ps on ps.id = m.p1_persona_id
  where m.season = ${input.season} and m.mode = 'ranked' and m.p1_persona_id is not null
  union all
  select ps.ranked_id, m.p2_legend, m.finished_at
  from match_history m
  join personas ps on ps.id = m.p2_persona_id
  where m.season = ${input.season} and m.mode = 'ranked' and m.p2_persona_id is not null`
      : sql``;
  const boardDisplayName = personaSchema
    ? sql`coalesce(p.display_name, ps.nick)`
    : sql`p.display_name`;
  const personaBoardJoin = personaSchema
    ? sql`left join personas ps on ps.ranked_id = s.account_id`
    : sql``;

  return sql`
with selected as materialized (
  select rp.account_id, rp.rating, rp.peak_rating, rp.games, rp.wins, rp.losses
  from ranked_profiles rp
  ${personaSelectedJoin}
  where rp.season = ${input.season} and rp.games > 0
  ${personaSelectedFilter}
),
match_accounts as materialized (
  select p1_account_id as account_id, p1_legend as legend, finished_at
  from match_history
  where season = ${input.season} and mode = 'ranked' and p1_account_id is not null
  ${peopleOnlyHistoryFilter}
  union all
  select p2_account_id, p2_legend, finished_at
  from match_history
  where season = ${input.season} and mode = 'ranked' and p2_account_id is not null
  ${peopleOnlyHistoryFilter}${personaMatchAccounts}
),
legend_usage as materialized (
  select account_id, legend, count(*) as uses, max(finished_at) as last_used
  from match_accounts
  group by account_id, legend
),
legend_pick as materialized (
  select distinct on (account_id) account_id, legend
  from legend_usage
  order by account_id, uses desc, last_used desc, legend asc
),
last_match as materialized (
  select account_id, max(finished_at) as last_match_at
  from match_accounts
  group by account_id
),
board as (
  select
    s.account_id,
    ${rankedPositionSql(sql.raw("s.rating"))} as rank_value,
    row_number() over (order by s.rating desc, s.games desc, s.account_id asc) as ordinal,
    s.rating,
    s.peak_rating,
    s.games,
    s.wins,
    s.losses,
    ${boardDisplayName} as display_name,
    lp.legend,
    to_char(
      lm.last_match_at at time zone 'utc',
      'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'
    ) as last_match_at
  from selected s
  left join profiles p on p.id = s.account_id
  ${personaBoardJoin}
  left join legend_pick lp on lp.account_id = s.account_id
  left join last_match lm on lm.account_id = s.account_id
),
board_json as (
  select
    json_build_object(
      'accountId', account_id,
      'rank', rank_value,
      'displayName', display_name,
      'rating', rating,
      'peakRating', peak_rating,
      'games', games,
      'wins', wins,
      'losses', losses,
      'legend', legend,
      'lastMatchAt', last_match_at
    ) as row_json,
    account_id as row_account_id,
    ordinal as row_ordinal
  from board
)
select json_build_object(
  'players', (select count(*)::int from board),
  'entries', (
    select coalesce(
      json_agg(t.row_json order by t.row_ordinal),
      '[]'::json
    )
    from (
      select row_json, row_ordinal
      from board_json
      order by row_ordinal
      limit ${input.limit}
    ) t
  ),
  'seasons', (
    select coalesce(json_agg(s.season), '[]'::json)
    from (
      select season from ranked_profiles
      union
      select season from ranked_matches
    ) s
  ),
  'viewer', (
    select v.row_json
    from board_json v
    where v.row_account_id = ${viewerAccountId}::uuid
    limit 1
  ),
  'ahead', (
    select a.row_json
    from board_json v
    join board_json a on a.row_ordinal = v.row_ordinal - 1
    where v.row_account_id = ${viewerAccountId}::uuid
    limit 1
  )
) as data`;
}

/**
 * Public leaderboard for one season: top `limit` entries plus the signed-in
 * viewer's own rank/stats (or `null` when the viewer has no ranked games).
 * Runs as a single SQL statement (#1111) and falls back to the pre-persona
 * query while migration 0016 is not applied (#1316).
 */
export async function getRankedLeaderboard(
  db: LeaderboardDb,
  input: LeaderboardQueryInput,
): Promise<LeaderboardPayload> {
  const peopleOnly = input.peopleOnly === true;
  let result;
  try {
    result = await db.execute(buildLeaderboardSql(input, { personaSchema: true, peopleOnly }));
  } catch (error) {
    if (!isMissingPersonaSchemaError(error)) throw error;
    result = await db.execute(
      buildLeaderboardSql(input, { personaSchema: false, peopleOnly: false }),
    );
  }

  const rows = result.rows;
  const data = ((rows[0] as { data?: unknown } | undefined)?.data ?? {}) as LeaderboardDataRow;
  const rawEntries = Array.isArray(data.entries) ? (data.entries as RawLeaderboardRow[]) : [];
  const entries: LeaderboardEntry[] = rawEntries.map(entryFromRaw);

  const seasonSet = new Set<string>([input.currentSeason, input.season]);
  const rawSeasons = Array.isArray(data.seasons) ? data.seasons : [];
  for (const value of rawSeasons) {
    if (typeof value === "string" && SEASON_PATTERN.test(value)) seasonSet.add(value);
  }
  const seasons = [...seasonSet].sort().reverse();

  let me: LeaderboardEntry | null = null;
  if (typeof data.viewer === "object" && data.viewer !== null) {
    me = entryFromRaw(data.viewer as RawLeaderboardRow);
  }
  let ahead: LeaderboardEntry | null = null;
  if (typeof data.ahead === "object" && data.ahead !== null) {
    ahead = entryFromRaw(data.ahead as RawLeaderboardRow);
  }

  return {
    season: input.season,
    currentSeason: input.currentSeason,
    seasons,
    entries,
    me,
    players: toNumber(data.players),
    ahead,
  };
}
