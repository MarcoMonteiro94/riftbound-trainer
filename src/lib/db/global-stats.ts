/**
 * Repositório das estatísticas globais (S8, #1102) sobre `match_history` e
 * `ranked_profiles`. Recebe o `db` como argumento e só devolve agregados
 * públicos: nenhuma conta/UUID, e-mail, deckId ou lista de cartas sai daqui.
 *
 * As queries filtram por período/modo (limites UTC inclusivos) usando os
 * índices existentes (`match_history_finished_idx`, `match_history_mode_finished_idx`,
 * `match_history_season_mode_idx`, `ranked_profiles_season_rating_idx`) e
 * agrupam no Postgres; os lados de cada partida (p1/p2) entram com um LATERAL
 * `VALUES` para não duplicar SQL de filtro.
 */
import { sql, type SQL } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import {
  GLOBAL_STATS_TOP_LIMIT,
  buildRankedDistribution,
  globalStatsTotals,
  toChampionsRow,
  toDeckPairsRow,
  toDecksRow,
  toLegendsRow,
  type GlobalStatsQuery,
  type GlobalStatsPayload,
  type StatsRowInput,
} from "@/lib/stats/global";
import { formatPeriodLabel } from "@/lib/stats/format";
import { STATS_MIN_DISTRIBUTION_GAMES } from "@/lib/stats/sample";

export type GlobalStatsDb = PostgresJsDatabase<Record<string, unknown>>;

interface SampleDbRow {
  readonly games: number;
  readonly wins: number;
}

interface LegendDbRow extends SampleDbRow {
  readonly legend: string;
}

interface ChampionDbRow extends SampleDbRow {
  readonly champion: string;
}

interface DeckPairDbRow extends SampleDbRow {
  readonly legend: string;
  readonly champion: string;
}

interface DeckDbRow extends SampleDbRow {
  readonly name: string;
  readonly legend: string;
  readonly champion: string;
  readonly source: string;
}

function toNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sampleInput(row: Partial<SampleDbRow>): StatsRowInput {
  return { games: toNumber(row.games), wins: toNumber(row.wins) };
}

function conditionsFor(query: GlobalStatsQuery, includeMode: boolean): SQL[] {
  const conditions: SQL[] = [];
  if (query.startMs !== null) {
    conditions.push(sql`m."finished_at" >= ${new Date(query.startMs).toISOString()}`);
  }
  if (query.endMs !== null) {
    conditions.push(sql`m."finished_at" <= ${new Date(query.endMs).toISOString()}`);
  }
  if (includeMode && query.mode !== "all") {
    conditions.push(sql`m."mode" = ${query.mode}`);
  }
  return conditions;
}

function whereClause(conditions: readonly SQL[]): SQL {
  return conditions.length === 0 ? sql`` : sql`where ${sql.join([...conditions], sql` and `)}`;
}

function sidesCte(where: SQL): SQL {
  return sql`with sides as (
    select
      side.legend,
      side.champion,
      side.source,
      side.deck_id,
      side.name,
      side.side_finished_at,
      side.side_match_id,
      side.won
    from match_history m
    cross join lateral (
      values
        (
          m.p1_legend,
          m.p1_champion,
          m.p1_deck_source,
          m.p1_deck_id,
          m.p1_deck_name,
          m.finished_at,
          m.match_id,
          case when m.winner_seat = 'p1' then 1 else 0 end
        ),
        (
          m.p2_legend,
          m.p2_champion,
          m.p2_deck_source,
          m.p2_deck_id,
          m.p2_deck_name,
          m.finished_at,
          m.match_id,
          case when m.winner_seat = 'p2' then 1 else 0 end
        )
    ) as side(
      legend,
      champion,
      source,
      deck_id,
      name,
      side_finished_at,
      side_match_id,
      won
    )
    ${where}
  )`;
}

/**
 * Agregados globais para um filtro já validado (`parseGlobalStatsQueryParams`).
 * `byMode` sempre separa casual/ranked no período (ignora o filtro `mode`);
 * `rankedDistribution` é `null` quando o filtro é `mode=casual`.
 */
export async function getGlobalStats(
  db: GlobalStatsDb,
  query: GlobalStatsQuery,
): Promise<GlobalStatsPayload> {
  const filteredWhere = whereClause(conditionsFor(query, true));
  const periodWhere = whereClause(conditionsFor(query, false));
  const sides = sidesCte(filteredWhere);

  const totalsPromise = db.execute(sql`
    with filtered as (
      select p1_account_id, p2_account_id
      from match_history m
      ${filteredWhere}
    )
    select
      (select count(*)::int from filtered) as matches,
      (
        select count(distinct account_id)::int
        from (
          select p1_account_id as account_id from filtered where p1_account_id is not null
          union all
          select p2_account_id as account_id from filtered where p2_account_id is not null
        ) participants
      ) as active_players
  `);

  const byModePromise = db.execute(sql`
    with filtered as (
      select "mode", p1_account_id, p2_account_id
      from match_history m
      ${periodWhere}
    ),
    participants as (
      select "mode", p1_account_id as account_id
      from filtered
      where p1_account_id is not null
      union all
      select "mode", p2_account_id as account_id
      from filtered
      where p2_account_id is not null
    )
    select
      count(*) filter (where "mode" = 'casual')::int as casual_matches,
      count(*) filter (where "mode" = 'ranked')::int as ranked_matches,
      (
        select count(distinct account_id)::int
        from participants
        where "mode" = 'casual'
      ) as casual_players,
      (
        select count(distinct account_id)::int
        from participants
        where "mode" = 'ranked'
      ) as ranked_players
    from filtered
  `);

  const legendsPromise = db.execute(sql`
    ${sides}
    select legend, count(*)::int as games, coalesce(sum(won), 0)::int as wins
    from sides
    group by legend
    order by games desc, wins desc, legend collate "C" asc
    limit ${GLOBAL_STATS_TOP_LIMIT}
  `);

  const championsPromise = db.execute(sql`
    ${sides}
    select champion, count(*)::int as games, coalesce(sum(won), 0)::int as wins
    from sides
    group by champion
    order by games desc, wins desc, champion collate "C" asc
    limit ${GLOBAL_STATS_TOP_LIMIT}
  `);

  const deckPairsPromise = db.execute(sql`
    ${sides}
    select
      legend,
      champion,
      count(*)::int as games,
      coalesce(sum(won), 0)::int as wins
    from sides
    group by legend, champion
    order by games desc, wins desc, legend collate "C" asc, champion collate "C" asc
    limit ${GLOBAL_STATS_TOP_LIMIT}
  `);

  const decksPromise = db.execute(sql`
    ${sides},
    grouped as (
      select
        (
          array_agg(sides.source order by sides.side_finished_at desc, sides.side_match_id desc)
        )[1] as source,
        (
          array_agg(sides.deck_id::text order by sides.side_finished_at desc, sides.side_match_id desc)
        )[1] as deck_id,
        (
          array_agg(sides.name order by sides.side_finished_at desc, sides.side_match_id desc)
        )[1] as name,
        (
          array_agg(sides.legend order by sides.side_finished_at desc, sides.side_match_id desc)
        )[1] as legend,
        (
          array_agg(sides.champion order by sides.side_finished_at desc, sides.side_match_id desc)
        )[1] as champion,
        count(*)::int as games,
        coalesce(sum(sides.won), 0)::int as wins
      from sides
      group by
        case
          when sides.source = 'saved' then 'saved:' || sides.deck_id::text
          else 'snap:' || jsonb_build_array(
            sides.source,
            sides.name,
            sides.legend,
            sides.champion
          )::text
        end
    )
    select *
    from grouped
    order by
      games desc,
      wins desc,
      source collate "C" asc,
      name collate "C" asc,
      legend collate "C" asc,
      champion collate "C" asc,
      coalesce(deck_id, '') collate "C" asc
    limit ${GLOBAL_STATS_TOP_LIMIT}
  `);

  const distributionPromise =
    query.mode === "casual"
      ? Promise.resolve(null)
      : db.execute(sql`
          select
            case
              when rating < 1000 then 'under-1000'
              when rating >= 1600 then '1600-plus'
              when rating < 1100 then '1000-1099'
              when rating < 1200 then '1100-1199'
              when rating < 1300 then '1200-1299'
              when rating < 1400 then '1300-1399'
              when rating < 1500 then '1400-1499'
              else '1500-1599'
            end as bucket,
            count(*)::int as count
          from ranked_profiles
          where season = ${query.rankedSeason} and games >= ${STATS_MIN_DISTRIBUTION_GAMES}
          group by 1
        `);

  const [
    totalsRows,
    byModeRows,
    legendRows,
    championRows,
    deckPairRows,
    deckRows,
    distributionRows,
  ] = await Promise.all([
    totalsPromise,
    byModePromise,
    legendsPromise,
    championsPromise,
    deckPairsPromise,
    decksPromise,
    distributionPromise,
  ]);

  const totalsRow = (totalsRows[0] ?? {}) as { matches?: unknown; active_players?: unknown };
  const totals = globalStatsTotals(toNumber(totalsRow.matches), toNumber(totalsRow.active_players));

  const modeRow = (byModeRows[0] ?? {}) as {
    casual_matches?: unknown;
    ranked_matches?: unknown;
    casual_players?: unknown;
    ranked_players?: unknown;
  };
  const byMode = {
    casual: {
      matches: toNumber(modeRow.casual_matches),
      activePlayers: toNumber(modeRow.casual_players),
    },
    ranked: {
      matches: toNumber(modeRow.ranked_matches),
      activePlayers: toNumber(modeRow.ranked_players),
    },
  };

  const distribution =
    distributionRows === null
      ? null
      : buildRankedDistribution(
          query.rankedSeason,
          (distributionRows as unknown as readonly { bucket: string; count: unknown }[]).map(
            (row) => ({
              bucket: String(row.bucket),
              count: toNumber(row.count),
            }),
          ),
        );

  return {
    period: query.period,
    season: query.season,
    mode: query.mode,
    currentSeason: query.currentSeason,
    periodLabel: formatPeriodLabel(query.period, query.season),
    totals,
    byMode,
    legends: (legendRows as unknown as readonly LegendDbRow[]).map((row) =>
      toLegendsRow(String(row.legend), sampleInput(row)),
    ),
    champions: (championRows as unknown as readonly ChampionDbRow[]).map((row) =>
      toChampionsRow(String(row.champion), sampleInput(row)),
    ),
    deckPairs: (deckPairRows as unknown as readonly DeckPairDbRow[]).map((row) =>
      toDeckPairsRow(String(row.legend), String(row.champion), sampleInput(row)),
    ),
    topDecks: (deckRows as unknown as readonly DeckDbRow[]).map((row) =>
      toDecksRow(
        {
          name: String(row.name),
          legend: String(row.legend),
          champion: String(row.champion),
          source: String(row.source),
        },
        sampleInput(row),
      ),
    ),
    rankedDistribution: distribution,
  };
}
