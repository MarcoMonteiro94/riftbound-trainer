/**
 * Repositório das estatísticas globais (S8, #1102) sobre `match_history` e
 * `ranked_profiles`. Recebe o `db` como argumento e só devolve agregados
 * públicos: nenhuma conta/UUID, e-mail, deckId ou lista de cartas sai daqui.
 *
 * Todos os agregados saem de uma única query com CTEs materializadas (#1111):
 * sete leituras sequenciais estouravam o deadline SSR de 4 s do
 * `readWithDeadline` (#1062) e continuam desnecessárias com o pool `pg` max 10
 * (#1135). As CTEs filtram por período/modo (limites UTC inclusivos) usando os
 * índices existentes e agrupam no Postgres; os lados de cada partida (p1/p2)
 * entram com um LATERAL `VALUES` para não duplicar SQL de filtro.
 */
import { sql, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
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
import { isMissingPersonaSchemaError } from "./schema-compat";

export type GlobalStatsDb = NodePgDatabase<Record<string, unknown>>;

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

interface GlobalStatsDataRow {
  readonly totals?: { readonly matches?: unknown; readonly active_players?: unknown };
  readonly byMode?: {
    readonly casual?: { readonly matches?: unknown; readonly activePlayers?: unknown };
    readonly ranked?: { readonly matches?: unknown; readonly activePlayers?: unknown };
  };
  readonly legends?: readonly LegendDbRow[];
  readonly champions?: readonly ChampionDbRow[];
  readonly deckPairs?: readonly DeckPairDbRow[];
  readonly topDecks?: readonly DeckDbRow[];
  readonly rankedDistribution?: unknown;
}

function toNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sampleInput(row: Partial<SampleDbRow>): StatsRowInput {
  return { games: toNumber(row.games), wins: toNumber(row.wins) };
}

interface GlobalQueryOptions {
  /** false = banco anterior à migration 0016 (sem personas). */
  readonly personaSchema?: boolean;
  /** Filtro só do admin: conta apenas partidas pessoa x pessoa. */
  readonly peopleOnly?: boolean;
}

function conditionsFor(
  query: GlobalStatsQuery,
  includeMode: boolean,
  options: GlobalQueryOptions,
): SQL[] {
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
  if (options.peopleOnly === true && options.personaSchema !== false) {
    conditions.push(sql`m."p1_persona_id" is null and m."p2_persona_id" is null`);
  }
  return conditions;
}

function whereClause(conditions: readonly SQL[]): SQL {
  return conditions.length === 0 ? sql`` : sql`where ${sql.join([...conditions], sql` and `)}`;
}

/**
 * Nome do deck de um lado. O de persona sai da Legend (#1467): partidas antigas
 * gravaram o nick da época no lugar.
 */
function deckNameColumn(seat: "p1" | "p2", personaSchema: boolean): SQL {
  const stored = sql.raw(`m."${seat}_deck_name"`);
  const value = personaSchema
    ? sql`case when ${sql.raw(`m."${seat}_persona_id"`)} is null then ${stored} else split_part(${sql.raw(`m."${seat}_legend"`)}, ' - ', 1) end`
    : stored;
  return sql`${value} as ${sql.raw(`${seat}_deck_name`)}`;
}

function buildGlobalStatsQuery(query: GlobalStatsQuery, options: GlobalQueryOptions = {}): SQL {
  const personaSchema = options.personaSchema !== false;
  const periodWhere = whereClause(conditionsFor(query, false, options));
  const checkedModeWhere = query.mode === "all" ? sql`` : sql`where mode = ${query.mode}`;
  const participantModeWhere = query.mode === "all" ? sql`` : sql`where p.mode = ${query.mode}`;
  const personaParticipants = personaSchema
    ? sql`
    union all
    select mode, 'persona:' || p1_persona_id as player_key
    from base
    where p1_persona_id is not null
    union all
    select mode, 'persona:' || p2_persona_id as player_key
    from base
    where p2_persona_id is not null`
    : sql``;

  const distributionJson =
    query.mode === "casual"
      ? sql`null::json`
      : sql`(
        select coalesce(
          json_agg(
            json_build_object('bucket', d.bucket, 'count', d.count)
            order by d.bucket
          ),
          '[]'::json
        )
        from (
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
          order by 1
        ) d
      )`;

  return sql`
with base as materialized (
  select
    m."mode" as mode,
    m."p1_account_id" as p1_account_id,
    m."p2_account_id" as p2_account_id,
    ${personaSchema ? sql`m."p1_persona_id" as p1_persona_id, m."p2_persona_id" as p2_persona_id,` : sql``}
    m."p1_deck_source" as p1_deck_source,
    m."p1_deck_id" as p1_deck_id,
    ${deckNameColumn("p1", personaSchema)},
    m."p1_legend" as p1_legend,
    m."p1_champion" as p1_champion,
    m."p2_deck_source" as p2_deck_source,
    m."p2_deck_id" as p2_deck_id,
    ${deckNameColumn("p2", personaSchema)},
    m."p2_legend" as p2_legend,
    m."p2_champion" as p2_champion,
    m."finished_at" as finished_at,
    m."match_id" as match_id,
    m."winner_seat" as winner_seat
  from match_history m
  ${periodWhere}
),
filtered as materialized (
  select * from base
  ${checkedModeWhere}
),
participants as (
  select mode, p1_account_id::text as player_key
  from base
  where p1_account_id is not null
  union all
  select mode, p2_account_id::text as player_key
  from base
  where p2_account_id is not null${personaParticipants}
),
sides as materialized (
  select
    side.legend,
    side.champion,
    side.source,
    side.deck_id,
    side.name,
    side.side_finished_at,
    side.side_match_id,
    side.won
  from filtered m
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
),
grouped_decks as (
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
select json_build_object(
  'totals', (
    select json_build_object(
      'matches', count(*)::int,
      'active_players', (
        select count(distinct p.player_key)::int
        from participants p
        ${participantModeWhere}
      )
    )
    from filtered
  ),
  'byMode', (
    select json_build_object(
      'casual', json_build_object(
        'matches', (select count(*)::int from base where mode = 'casual'),
        'activePlayers', (
          select count(distinct player_key)::int from participants where mode = 'casual'
        )
      ),
      'ranked', json_build_object(
        'matches', (select count(*)::int from base where mode = 'ranked'),
        'activePlayers', (
          select count(distinct player_key)::int from participants where mode = 'ranked'
        )
      )
    )
  ),
  'legends', (
    select coalesce(
      json_agg(
        json_build_object('legend', l.legend, 'games', l.games, 'wins', l.wins)
        order by l.games desc, l.wins desc, l.legend collate "C" asc
      ),
      '[]'::json
    )
    from (
      select legend, count(*)::int as games, coalesce(sum(won), 0)::int as wins
      from sides
      group by legend
      order by games desc, wins desc, legend collate "C" asc
      limit ${GLOBAL_STATS_TOP_LIMIT}
    ) l
  ),
  'champions', (
    select coalesce(
      json_agg(
        json_build_object('champion', c.champion, 'games', c.games, 'wins', c.wins)
        order by c.games desc, c.wins desc, c.champion collate "C" asc
      ),
      '[]'::json
    )
    from (
      select champion, count(*)::int as games, coalesce(sum(won), 0)::int as wins
      from sides
      group by champion
      order by games desc, wins desc, champion collate "C" asc
      limit ${GLOBAL_STATS_TOP_LIMIT}
    ) c
  ),
  'deckPairs', (
    select coalesce(
      json_agg(
        json_build_object(
          'legend', p.legend,
          'champion', p.champion,
          'games', p.games,
          'wins', p.wins
        )
        order by p.games desc, p.wins desc, p.legend collate "C" asc, p.champion collate "C" asc
      ),
      '[]'::json
    )
    from (
      select
        legend,
        champion,
        count(*)::int as games,
        coalesce(sum(won), 0)::int as wins
      from sides
      group by legend, champion
      order by games desc, wins desc, legend collate "C" asc, champion collate "C" asc
      limit ${GLOBAL_STATS_TOP_LIMIT}
    ) p
  ),
  'topDecks', (
    select coalesce(
      json_agg(
        json_build_object(
          'name', d.name,
          'legend', d.legend,
          'champion', d.champion,
          'source', d.source,
          'games', d.games,
          'wins', d.wins
        )
        order by
          d.games desc,
          d.wins desc,
          d.source collate "C" asc,
          d.name collate "C" asc,
          d.legend collate "C" asc,
          d.champion collate "C" asc,
          coalesce(d.deck_id, '') collate "C" asc
      ),
      '[]'::json
    )
    from (
      select *
      from grouped_decks
      order by
        games desc,
        wins desc,
        source collate "C" asc,
        name collate "C" asc,
        legend collate "C" asc,
        champion collate "C" asc,
        coalesce(deck_id, '') collate "C" asc
      limit ${GLOBAL_STATS_TOP_LIMIT}
    ) d
  ),
  'rankedDistribution', ${distributionJson}
) as data`;
}

/**
 * Agregados globais para um filtro já validado (`parseGlobalStatsQueryParams`).
 * `byMode` sempre separa casual/ranked no período (ignora o filtro `mode`);
 * `rankedDistribution` é `null` quando o filtro é `mode=casual`. Uma única
 * query/round-trip em cada chamada (#1111).
 */
export async function getGlobalStats(
  db: GlobalStatsDb,
  query: GlobalStatsQuery,
  options: { readonly peopleOnly?: boolean } = {},
): Promise<GlobalStatsPayload> {
  let result;
  try {
    result = await db.execute(
      buildGlobalStatsQuery(query, {
        personaSchema: true,
        peopleOnly: options.peopleOnly === true,
      }),
    );
  } catch (error) {
    if (!isMissingPersonaSchemaError(error)) throw error;
    result = await db.execute(buildGlobalStatsQuery(query, { personaSchema: false }));
  }
  const rows = result.rows;
  const data = ((rows[0] as { data?: unknown } | undefined)?.data ?? {}) as GlobalStatsDataRow;

  const totalsRow = data.totals ?? {};
  const totals = globalStatsTotals(toNumber(totalsRow.matches), toNumber(totalsRow.active_players));

  const modeRow = data.byMode ?? {};
  const byMode = {
    casual: {
      matches: toNumber(modeRow.casual?.matches),
      activePlayers: toNumber(modeRow.casual?.activePlayers),
    },
    ranked: {
      matches: toNumber(modeRow.ranked?.matches),
      activePlayers: toNumber(modeRow.ranked?.activePlayers),
    },
  };

  const distributionRows = Array.isArray(data.rankedDistribution)
    ? (data.rankedDistribution as readonly { bucket?: unknown; count?: unknown }[])
    : [];
  const distribution =
    query.mode === "casual"
      ? null
      : buildRankedDistribution(
          query.rankedSeason,
          distributionRows.map((row) => ({
            bucket: String(row.bucket),
            count: toNumber(row.count),
          })),
        );

  const legends = Array.isArray(data.legends) ? data.legends : [];
  const champions = Array.isArray(data.champions) ? data.champions : [];
  const deckPairs = Array.isArray(data.deckPairs) ? data.deckPairs : [];
  const topDecks = Array.isArray(data.topDecks) ? data.topDecks : [];

  return {
    period: query.period,
    season: query.season,
    mode: query.mode,
    currentSeason: query.currentSeason,
    periodLabel: formatPeriodLabel(query.period, query.season),
    totals,
    byMode,
    legends: legends.map((row) => toLegendsRow(String(row.legend), sampleInput(row))),
    champions: champions.map((row) => toChampionsRow(String(row.champion), sampleInput(row))),
    deckPairs: deckPairs.map((row) =>
      toDeckPairsRow(String(row.legend), String(row.champion), sampleInput(row)),
    ),
    topDecks: topDecks.map((row) =>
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
