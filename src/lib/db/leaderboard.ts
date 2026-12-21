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
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  toLeaderboardEntry,
  type LeaderboardEntry,
  type LeaderboardPayload,
  type LeaderboardRow,
} from "@/lib/leaderboard";
import { SEASON_PATTERN } from "@/lib/sim/online/ranked";

export type LeaderboardDb = NodePgDatabase<Record<string, unknown>>;

export interface LeaderboardQueryInput {
  readonly season: string;
  readonly currentSeason: string;
  readonly limit: number;
  readonly viewerAccountId?: string | null;
}

interface RawLeaderboardRow {
  readonly accountId?: unknown;
  readonly displayName?: unknown;
  readonly rating?: unknown;
  readonly peakRating?: unknown;
  readonly games?: unknown;
  readonly wins?: unknown;
  readonly losses?: unknown;
  readonly ahead?: unknown;
}

interface LeaderboardDataRow {
  readonly entries?: unknown;
  readonly seasons?: unknown;
  readonly viewer?: unknown;
}

function toNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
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
  };
}

/**
 * Public leaderboard for one season: top `limit` entries plus the signed-in
 * viewer's own rank/stats (or `null` when the viewer has no ranked games).
 * Runs as a single SQL statement (#1111).
 */
export async function getRankedLeaderboard(
  db: LeaderboardDb,
  input: LeaderboardQueryInput,
): Promise<LeaderboardPayload> {
  const viewerAccountId = input.viewerAccountId ?? null;
  const result = await db.execute(sql`
with selected as materialized (
  select account_id, rating, peak_rating, games, wins, losses
  from ranked_profiles
  where season = ${input.season} and games > 0
),
top as (
  select rp.account_id, rp.rating, rp.peak_rating, rp.games, rp.wins, rp.losses, p.display_name
  from selected rp
  left join profiles p on p.id = rp.account_id
  order by rp.rating desc, rp.games desc, rp.account_id asc
  limit ${input.limit}
),
viewer as (
  select rp.account_id, rp.rating, rp.peak_rating, rp.games, rp.wins, rp.losses, p.display_name
  from selected rp
  left join profiles p on p.id = rp.account_id
  where rp.account_id = ${viewerAccountId}::uuid
  limit 1
)
select json_build_object(
  'entries', (
    select coalesce(
      json_agg(
        json_build_object(
          'accountId', t.account_id,
          'displayName', t.display_name,
          'rating', t.rating,
          'peakRating', t.peak_rating,
          'games', t.games,
          'wins', t.wins,
          'losses', t.losses
        )
        order by t.rating desc, t.games desc, t.account_id asc
      ),
      '[]'::json
    )
    from top t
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
    select json_build_object(
      'accountId', v.account_id,
      'displayName', v.display_name,
      'rating', v.rating,
      'peakRating', v.peak_rating,
      'games', v.games,
      'wins', v.wins,
      'losses', v.losses,
      'ahead', (
        select count(*)::int
        from selected s
        where s.rating > v.rating
          or (s.rating = v.rating and s.games > v.games)
          or (s.rating = v.rating and s.games = v.games and s.account_id < v.account_id)
      )
    )
    from viewer v
  )
) as data`);

  const rows = result.rows;
  const data = ((rows[0] as { data?: unknown } | undefined)?.data ?? {}) as LeaderboardDataRow;
  const rawEntries = Array.isArray(data.entries) ? (data.entries as RawLeaderboardRow[]) : [];
  const entries: LeaderboardEntry[] = rawEntries.map((row, index) =>
    toLeaderboardEntry(rowFromRaw(row), index + 1),
  );

  const seasonSet = new Set<string>([input.currentSeason, input.season]);
  const rawSeasons = Array.isArray(data.seasons) ? data.seasons : [];
  for (const value of rawSeasons) {
    if (typeof value === "string" && SEASON_PATTERN.test(value)) seasonSet.add(value);
  }
  const seasons = [...seasonSet].sort().reverse();

  let me: LeaderboardEntry | null = null;
  if (typeof data.viewer === "object" && data.viewer !== null) {
    const rawViewer = data.viewer as RawLeaderboardRow;
    me = toLeaderboardEntry(rowFromRaw(rawViewer), toNumber(rawViewer.ahead) + 1);
  }

  return {
    season: input.season,
    currentSeason: input.currentSeason,
    seasons,
    entries,
    me,
  };
}
