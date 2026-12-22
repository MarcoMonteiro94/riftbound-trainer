/**
 * Repositório das estatísticas do meta (#1289) sobre `match_history` e
 * `match_history_deck_cards`. Recebe o `db` como argumento e devolve só os
 * agregados do contrato em `src/lib/stats/meta-contract.ts`: nenhuma conta,
 * UUID, e-mail, nome de jogador ou nome de deck sai daqui.
 *
 * Competem apenas partidas online entre duas contas distintas (ambas as
 * `*_account_id` preenchidas): prática, guest e treino ficam fora. Espelho
 * (mesma Legend dos dois lados) é contado à parte: não entra em `games`/`wins`
 * da Legend nem em `cells`. Ordem, turnos, lista e mão são opcionais: cada
 * agregado usa só as linhas em que o dado existe e nunca inventa zero.
 *
 * Tudo sai de uma única query com CTEs em cada rota, como em `global-stats.ts`.
 */
import { sql, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { formatPeriodLabel } from "@/lib/stats/format";
import type { GlobalStatsQuery } from "@/lib/stats/global";
import { isMissingPersonaSchemaError } from "./schema-compat";
import {
  metaLegendDetailSchema,
  metaOverviewSchema,
  type MetaLegendDetail,
  type MetaOverview,
} from "@/lib/stats/meta-contract";

export type MetaStatsDb = NodePgDatabase<Record<string, unknown>>;

function toNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  return toNumber(value);
}

function toRecord(value: unknown): { games: number; wins: number } {
  const row = (value ?? {}) as { games?: unknown; wins?: unknown };
  return { games: toNumber(row.games), wins: toNumber(row.wins) };
}

export interface MetaQueryOptions {
  /** Filtro só do admin: conta apenas partidas pessoa x pessoa. */
  readonly peopleOnly?: boolean;
}

interface MetaBuildOptions extends MetaQueryOptions {
  /** false = banco anterior à migration 0016 (sem personas). */
  readonly personaSchema?: boolean;
}

function conditionsFor(query: GlobalStatsQuery, options: MetaBuildOptions = {}): SQL[] {
  const personaSchema = options.personaSchema !== false;
  const conditions: SQL[] = personaSchema
    ? [
        sql`(m."p1_account_id" is not null or m."p1_persona_id" is not null)`,
        sql`(m."p2_account_id" is not null or m."p2_persona_id" is not null)`,
        sql`(m."p1_account_id" is null or m."p2_account_id" is null or m."p1_account_id" <> m."p2_account_id")`,
        sql`(m."p1_persona_id" is null or m."p2_persona_id" is null or m."p1_persona_id" <> m."p2_persona_id")`,
      ]
    : [
        sql`m."p1_account_id" is not null`,
        sql`m."p2_account_id" is not null`,
        sql`m."p1_account_id" <> m."p2_account_id"`,
      ];
  if (query.startMs !== null) {
    conditions.push(sql`m."finished_at" >= ${new Date(query.startMs).toISOString()}`);
  }
  if (query.endMs !== null) {
    conditions.push(sql`m."finished_at" <= ${new Date(query.endMs).toISOString()}`);
  }
  if (query.mode !== "all") {
    conditions.push(sql`m."mode" = ${query.mode}`);
  }
  if (options.peopleOnly === true && personaSchema) {
    conditions.push(sql`m."p1_persona_id" is null and m."p2_persona_id" is null`);
  }
  return conditions;
}

function whereClause(conditions: readonly SQL[]): SQL {
  return sql`where ${sql.join([...conditions], sql` and `)}`;
}

/** Monta a query única de `GET /api/stats/meta` (exportada para EXPLAIN/testes). */
export function buildMetaOverviewSql(query: GlobalStatsQuery, options: MetaBuildOptions = {}): SQL {
  const personaSchema = options.personaSchema !== false;
  const p1Player = personaSchema
    ? sql`coalesce(m.p1_account_id::text, 'persona:' || m.p1_persona_id)`
    : sql`m.p1_account_id::text`;
  const p2Player = personaSchema
    ? sql`coalesce(m.p2_account_id::text, 'persona:' || m.p2_persona_id)`
    : sql`m.p2_account_id::text`;
  const where = whereClause(conditionsFor(query, options));
  return sql`
with filtered as materialized (
  select
    m."match_id" as match_id,
    m."winner_seat" as winner_seat,
    m."p1_account_id" as p1_account_id,
    m."p2_account_id" as p2_account_id,
    ${personaSchema ? sql`m."p1_persona_id" as p1_persona_id, m."p2_persona_id" as p2_persona_id,` : sql``}
    m."p1_legend" as p1_legend,
    m."p2_legend" as p2_legend,
    m."first_player" as first_player,
    m."turns" as turns
  from match_history m
  ${where}
),
sides as materialized (
  select
    s.legend,
    s.opponent_legend,
    s.player_key,
    s.won,
    s.mirror,
    (m.first_player is not null) as order_known,
    (m.first_player = s.seat) as is_first,
    m.turns
  from filtered m
  cross join lateral (
    values
      (
        m.p1_legend,
        m.p2_legend,
        ${p1Player},
        'p1',
        (m.winner_seat = 'p1'),
        (m.p1_legend = m.p2_legend)
      ),
      (
        m.p2_legend,
        m.p1_legend,
        ${p2Player},
        'p2',
        (m.winner_seat = 'p2'),
        (m.p1_legend = m.p2_legend)
      )
  ) as s(legend, opponent_legend, player_key, seat, won, mirror)
),
legends as (
  select
    s.legend,
    count(*) filter (where not s.mirror)::int as games,
    count(*) filter (where not s.mirror and s.won)::int as wins,
    (count(*) filter (where s.mirror) / 2)::int as mirrors,
    count(distinct s.player_key)::int as players,
    json_build_object(
      'games', count(*) filter (where not s.mirror and s.order_known and s.is_first)::int,
      'wins', count(*) filter (where not s.mirror and s.order_known and s.is_first and s.won)::int
    ) as first,
    json_build_object(
      'games', count(*) filter (where not s.mirror and s.order_known and not s.is_first)::int,
      'wins', count(*) filter (where not s.mirror and s.order_known and not s.is_first and s.won)::int
    ) as second,
    percentile_cont(0.5) within group (order by s.turns)
      filter (where not s.mirror and s.turns is not null) as median_turns
  from sides s
  group by s.legend
),
cells as (
  select
    s.legend,
    s.opponent_legend as opponent,
    count(*)::int as games,
    count(*) filter (where s.won)::int as wins,
    json_build_object(
      'games', count(*) filter (where s.order_known and s.is_first)::int,
      'wins', count(*) filter (where s.order_known and s.is_first and s.won)::int
    ) as first,
    json_build_object(
      'games', count(*) filter (where s.order_known and not s.is_first)::int,
      'wins', count(*) filter (where s.order_known and not s.is_first and s.won)::int
    ) as second,
    percentile_cont(0.5) within group (order by s.turns)
      filter (where s.turns is not null) as median_turns
  from sides s
  where not s.mirror
  group by s.legend, s.opponent_legend
),
mirrors as (
  select
    s.legend,
    (count(*) / 2)::int as matches,
    json_build_object(
      'games', count(*) filter (where s.order_known and s.is_first)::int,
      'wins', count(*) filter (where s.order_known and s.is_first and s.won)::int
    ) as first,
    percentile_cont(0.5) within group (order by s.turns)
      filter (where s.turns is not null) as median_turns
  from sides s
  where s.mirror
  group by s.legend
)
select json_build_object(
  'matches', (select count(*)::int from filtered),
  'players', (select count(distinct player_key)::int from sides),
  'legends', (
    select coalesce(
      json_agg(
        json_build_object(
          'legend', l.legend,
          'games', l.games,
          'wins', l.wins,
          'mirrors', l.mirrors,
          'players', l.players,
          'first', l.first,
          'second', l.second,
          'medianTurns', l.median_turns
        )
        order by l.games desc, l.wins desc, l.legend collate "C" asc
      ),
      '[]'::json
    )
    from legends l
  ),
  'cells', (
    select coalesce(
      json_agg(
        json_build_object(
          'legend', c.legend,
          'opponent', c.opponent,
          'games', c.games,
          'wins', c.wins,
          'first', c.first,
          'second', c.second,
          'medianTurns', c.median_turns
        )
        order by c.games desc, c.legend collate "C" asc, c.opponent collate "C" asc
      ),
      '[]'::json
    )
    from cells c
  ),
  'mirrors', (
    select coalesce(
      json_agg(
        json_build_object(
          'legend', m.legend,
          'matches', m.matches,
          'first', m.first,
          'medianTurns', m.median_turns
        )
        order by m.matches desc, m.legend collate "C" asc
      ),
      '[]'::json
    )
    from mirrors m
  )
) as data`;
}

/** Monta a query única de `GET /api/stats/meta/legend` (exportada para EXPLAIN/testes). */
export function buildMetaLegendDetailSql(
  query: GlobalStatsQuery,
  legend: string,
  options: MetaBuildOptions = {},
): SQL {
  const personaSchema = options.personaSchema !== false;
  const p1Player = personaSchema
    ? sql`coalesce(m.p1_account_id::text, 'persona:' || m.p1_persona_id)`
    : sql`m.p1_account_id::text`;
  const p2Player = personaSchema
    ? sql`coalesce(m.p2_account_id::text, 'persona:' || m.p2_persona_id)`
    : sql`m.p2_account_id::text`;
  const where = whereClause(conditionsFor(query, options));
  return sql`
with filtered as materialized (
  select
    m."match_id" as match_id,
    m."winner_seat" as winner_seat,
    m."p1_account_id" as p1_account_id,
    m."p2_account_id" as p2_account_id,
    ${personaSchema ? sql`m."p1_persona_id" as p1_persona_id, m."p2_persona_id" as p2_persona_id,` : sql``}
    m."p1_legend" as p1_legend,
    m."p2_legend" as p2_legend,
    m."p1_champion" as p1_champion,
    m."p2_champion" as p2_champion,
    m."p1_opening_hand" as p1_opening_hand,
    m."p2_opening_hand" as p2_opening_hand,
    m."p1_mulligan_returned" as p1_mulligan_returned,
    m."p2_mulligan_returned" as p2_mulligan_returned,
    m."p1_hand_kept" as p1_hand_kept,
    m."p2_hand_kept" as p2_hand_kept
  from match_history m
  ${where}
),
legend_sides as materialized (
  select
    s.match_id,
    s.seat,
    s.legend,
    s.champion,
    s.player_key,
    s.won,
    s.opening_hand,
    s.mulligan_returned,
    s.hand_kept
  from filtered m
  cross join lateral (
    values
      (
        m.match_id,
        'p1',
        m.p1_legend,
        m.p1_champion,
        ${p1Player},
        (m.winner_seat = 'p1'),
        m.p1_opening_hand,
        m.p1_mulligan_returned,
        m.p1_hand_kept
      ),
      (
        m.match_id,
        'p2',
        m.p2_legend,
        m.p2_champion,
        ${p2Player},
        (m.winner_seat = 'p2'),
        m.p2_opening_hand,
        m.p2_mulligan_returned,
        m.p2_hand_kept
      )
  ) as s(
    match_id,
    seat,
    legend,
    champion,
    player_key,
    won,
    opening_hand,
    mulligan_returned,
    hand_kept
  )
  where s.legend = ${legend}
),
side_cards as materialized (
  select
    s.match_id,
    s.seat,
    c.section,
    c.card_name,
    c.copies
  from legend_sides s
  join match_history_deck_cards c
    on c.match_id = s.match_id and c.seat = s.seat
),
lists_and_hands as (
  select
    (
      select count(*)::int
      from (select distinct match_id, seat from side_cards) listed
    ) as lists,
    (
      select count(*)::int
      from legend_sides s
      where s.opening_hand is not null
        or s.mulligan_returned is not null
        or s.hand_kept is not null
    ) as hands_tracked,
    (
      select count(*)::int
      from legend_sides s
      where s.mulligan_returned is not null
        and jsonb_array_length(s.mulligan_returned) = 0
    ) as kept_all
),
hand_events as (
  select distinct s.match_id, s.seat, 'opening'::text as kind, card.value as card
  from legend_sides s
  cross join lateral jsonb_array_elements_text(s.opening_hand) as card(value)
  where s.opening_hand is not null
  union all
  select distinct s.match_id, s.seat, 'returned'::text as kind, card.value as card
  from legend_sides s
  cross join lateral jsonb_array_elements_text(s.mulligan_returned) as card(value)
  where s.mulligan_returned is not null
  union all
  select distinct s.match_id, s.seat, 'kept'::text as kind, card.value as card
  from legend_sides s
  cross join lateral jsonb_array_elements_text(s.hand_kept) as card(value)
  where s.hand_kept is not null
),
hand_cards as (
  select
    e.card,
    count(*) filter (where e.kind = 'opening')::int as opening,
    count(*) filter (where e.kind = 'returned')::int as returned,
    count(*) filter (where e.kind = 'kept')::int as kept
  from hand_events e
  group by e.card
),
side_lists as materialized (
  select
    s.match_id,
    s.seat,
    s.player_key,
    s.champion,
    s.won,
    jsonb_build_object(
      'champion', s.champion,
      'cards', jsonb_agg(
        jsonb_build_array(c.section, c.card_name, c.copies)
        order by c.section collate "C" asc, c.card_name collate "C" asc
      )
    )::text as signature,
    jsonb_agg(
      jsonb_build_array(c.section, c.card_name, c.copies)
      order by c.section collate "C" asc, c.card_name collate "C" asc
    ) as cards
  from legend_sides s
  join side_cards c on c.match_id = s.match_id and c.seat = s.seat
  group by s.match_id, s.seat, s.player_key, s.champion, s.won
),
popular as (
  select
    signature,
    min(champion) as champion,
    count(distinct player_key)::int as players,
    count(*)::int as games,
    count(*) filter (where won)::int as wins,
    (array_agg(cards order by match_id asc, seat asc))[1] as cards
  from side_lists
  group by signature
  having count(distinct player_key) >= 3
  order by games desc, wins desc, signature collate "C" asc
  limit 3
)
select json_build_object(
  'lists', (select lists from lists_and_hands),
  'cards', (
    select coalesce(
      json_agg(
        json_build_object(
          'card', m.card,
          'lists', m.lists,
          'copies', json_build_array(m.c1, m.c2, m.c3),
          'totalCopies', m.total_copies
        )
        order by m.lists desc, m.total_copies desc, m.card collate "C" asc
      ),
      '[]'::json
    )
    from (
      select
        c.card_name as card,
        count(*)::int as lists,
        count(*) filter (where c.copies = 1)::int as c1,
        count(*) filter (where c.copies = 2)::int as c2,
        count(*) filter (where c.copies >= 3)::int as c3,
        sum(c.copies)::int as total_copies
      from side_cards c
      where c.section = 'main'
      group by c.card_name
    ) m
  ),
  'battlefields', (
    select coalesce(
      json_agg(
        json_build_object('card', b.card, 'lists', b.lists)
        order by b.lists desc, b.card collate "C" asc
      ),
      '[]'::json
    )
    from (
      select c.card_name as card, count(*)::int as lists
      from side_cards c
      where c.section = 'battlefield'
      group by c.card_name
    ) b
  ),
  'hands', json_build_object(
    'tracked', (select hands_tracked from lists_and_hands),
    'keptAll', (select kept_all from lists_and_hands),
    'cards', (
      select coalesce(
        json_agg(
          json_build_object(
            'card', h.card,
            'opening', h.opening,
            'returned', h.returned,
            'kept', h.kept
          )
          order by h.opening desc, h.kept desc, h.returned desc, h.card collate "C" asc
        ),
        '[]'::json
      )
      from hand_cards h
    )
  ),
  'popularDecks', (
    select coalesce(
      json_agg(
        json_build_object(
          'champion', p.champion,
          'players', p.players,
          'games', p.games,
          'wins', p.wins,
          'main', coalesce((
            select jsonb_agg(
              jsonb_build_object('card', e->>1, 'copies', (e->>2)::int)
              order by (e->>1) collate "C" asc
            )
            from jsonb_array_elements(p.cards) e
            where e->>0 = 'main'
          ), '[]'::jsonb),
          'runes', coalesce((
            select jsonb_agg(
              jsonb_build_object('card', e->>1, 'copies', (e->>2)::int)
              order by (e->>1) collate "C" asc
            )
            from jsonb_array_elements(p.cards) e
            where e->>0 = 'rune'
          ), '[]'::jsonb),
          'battlefields', coalesce((
            select jsonb_agg(
              jsonb_build_object('card', e->>1, 'copies', (e->>2)::int)
              order by (e->>1) collate "C" asc
            )
            from jsonb_array_elements(p.cards) e
            where e->>0 = 'battlefield'
          ), '[]'::jsonb)
        )
        order by p.games desc, p.wins desc, p.signature collate "C" asc
      ),
      '[]'::json
    )
    from popular p
  )
) as data`;
}

interface OverviewDataRow {
  readonly matches?: unknown;
  readonly players?: unknown;
  readonly legends?: readonly Record<string, unknown>[];
  readonly cells?: readonly Record<string, unknown>[];
  readonly mirrors?: readonly Record<string, unknown>[];
}

interface DetailDataRow {
  readonly lists?: unknown;
  readonly cards?: readonly Record<string, unknown>[];
  readonly battlefields?: readonly Record<string, unknown>[];
  readonly hands?: {
    readonly tracked?: unknown;
    readonly keptAll?: unknown;
    readonly cards?: readonly Record<string, unknown>[];
  };
  readonly popularDecks?: readonly Record<string, unknown>[];
}

function mapCards(rows: readonly Record<string, unknown>[] | undefined): MetaLegendDetail["cards"] {
  return (rows ?? []).map((row) => {
    const copies = Array.isArray(row.copies) ? row.copies : [];
    return {
      card: String(row.card),
      lists: toNumber(row.lists),
      copies: [toNumber(copies[0]), toNumber(copies[1]), toNumber(copies[2])] as [
        number,
        number,
        number,
      ],
      totalCopies: toNumber(row.totalCopies),
    };
  });
}

function mapDeckCards(value: unknown): { card: string; copies: number }[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    const row = entry as { card?: unknown; copies?: unknown };
    return { card: String(row.card), copies: toNumber(row.copies) };
  });
}

/**
 * Agregados do meta para um filtro já validado (`parseGlobalStatsQueryParams`).
 * Uma única query/round-trip; `updatedAt` é o instante UTC da resposta (o
 * relógio é injetável via `now` para testes determinísticos).
 */
export async function getMetaOverview(
  db: MetaStatsDb,
  query: GlobalStatsQuery,
  now: number = Date.now(),
  options: MetaQueryOptions = {},
): Promise<MetaOverview> {
  let result;
  try {
    result = await db.execute(buildMetaOverviewSql(query, { personaSchema: true, ...options }));
  } catch (error) {
    if (!isMissingPersonaSchemaError(error)) throw error;
    result = await db.execute(buildMetaOverviewSql(query, { personaSchema: false }));
  }
  const data = ((result.rows[0] as { data?: unknown } | undefined)?.data ?? {}) as OverviewDataRow;

  return metaOverviewSchema.parse({
    period: query.period,
    season: query.season,
    mode: query.mode,
    periodLabel: formatPeriodLabel(query.period, query.season),
    updatedAt: new Date(now).toISOString(),
    matches: toNumber(data.matches),
    players: toNumber(data.players),
    legends: (data.legends ?? []).map((row) => ({
      legend: String(row.legend),
      games: toNumber(row.games),
      wins: toNumber(row.wins),
      mirrors: toNumber(row.mirrors),
      players: toNumber(row.players),
      first: toRecord(row.first),
      second: toRecord(row.second),
      medianTurns: toNullableNumber(row.medianTurns),
    })),
    cells: (data.cells ?? []).map((row) => ({
      legend: String(row.legend),
      opponent: String(row.opponent),
      games: toNumber(row.games),
      wins: toNumber(row.wins),
      first: toRecord(row.first),
      second: toRecord(row.second),
      medianTurns: toNullableNumber(row.medianTurns),
    })),
    mirrors: (data.mirrors ?? []).map((row) => ({
      legend: String(row.legend),
      matches: toNumber(row.matches),
      first: toRecord(row.first),
      medianTurns: toNullableNumber(row.medianTurns),
    })),
  });
}

/** Detalhe de uma Legend já validada contra o catálogo (rota responde 404 se não). */
export async function getMetaLegendDetail(
  db: MetaStatsDb,
  query: GlobalStatsQuery,
  legend: string,
  now: number = Date.now(),
  options: MetaQueryOptions = {},
): Promise<MetaLegendDetail> {
  let result;
  try {
    result = await db.execute(
      buildMetaLegendDetailSql(query, legend, { personaSchema: true, ...options }),
    );
  } catch (error) {
    if (!isMissingPersonaSchemaError(error)) throw error;
    result = await db.execute(buildMetaLegendDetailSql(query, legend, { personaSchema: false }));
  }
  const data = ((result.rows[0] as { data?: unknown } | undefined)?.data ?? {}) as DetailDataRow;

  return metaLegendDetailSchema.parse({
    period: query.period,
    season: query.season,
    mode: query.mode,
    periodLabel: formatPeriodLabel(query.period, query.season),
    updatedAt: new Date(now).toISOString(),
    legend,
    lists: toNumber(data.lists),
    cards: mapCards(data.cards),
    battlefields: (data.battlefields ?? []).map((row) => ({
      card: String(row.card),
      lists: toNumber(row.lists),
    })),
    hands: {
      tracked: toNumber(data.hands?.tracked),
      keptAll: toNumber(data.hands?.keptAll),
      cards: (data.hands?.cards ?? []).map((row) => ({
        card: String(row.card),
        opening: toNumber(row.opening),
        returned: toNumber(row.returned),
        kept: toNumber(row.kept),
      })),
    },
    popularDecks: (data.popularDecks ?? []).map((row) => ({
      champion: String(row.champion),
      players: toNumber(row.players),
      games: toNumber(row.games),
      wins: toNumber(row.wins),
      main: mapDeckCards(row.main),
      runes: mapDeckCards(row.runes),
      battlefields: mapDeckCards(row.battlefields),
    })),
  });
}
