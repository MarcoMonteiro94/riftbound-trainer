/**
 * Drizzle schema. Tables land here as features need them; run
 * `pnpm db:generate` to emit a migration into supabase/migrations.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { GameConfigInput, GameEndReason, Intent, Seat } from "../sim/engine";
import type { DeckList } from "../sim/cards/deck-list";
import type { BugReportContext, FeedbackStatus, FeedbackType } from "../feedback";
import type { DeckMeta } from "../sim/online/decks";
import type { RoomRecord } from "../sim/online/store";
import type { MatchReplay } from "../sim/replay/format";

/**
 * Profile da conta (F8, issue #1003): 1 linha por usuário do Supabase Auth.
 * A FK para `auth.users` e o trigger de criação vivem na migration (o schema
 * Drizzle precisa gerar/validar num Postgres sem o schema `auth`). `premium` é
 * só leitura para o usuário; só service_role/admin altera (RLS + trigger +
 * grants na migration).
 */
export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey(),
  displayName: text("display_name"),
  premium: boolean("premium").notNull().default(false),
  /** Cosméticos da conta (F8 #1019): enum fechado do pack; default Archive Gold. */
  playmatId: text("playmat_id").notNull().default("playmat-archive-gold"),
  cardbackId: text("cardback_id").notNull().default("cardback-archive-gold"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Personas das filas online (#1316): identidade própria, sem conta no Auth.
 * `id` é o id fixo do catálogo (`src/server/online/personas/catalog.ts`);
 * `nick` é o nome público usado em histórico e Classificação. `ranked_id` é
 * a identidade UUID fixa que as tabelas Ranked (`account_id`) podem usar sem
 * criar um usuário falso no Auth; nunca é serializada em API. RLS fica ligada
 * sem policies e só o servidor lê/escreve.
 */
export const personas = pgTable(
  "personas",
  {
    id: text("id").primaryKey(),
    nick: text("nick").notNull(),
    rankedId: uuid("ranked_id").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("personas_id_check", sql`char_length(btrim(${t.id})) between 1 and 80`),
    check("personas_nick_check", sql`char_length(btrim(${t.nick})) between 1 and 80`),
  ],
);

/**
 * Histórico de versões das personas (#1318): pesos e deck, data, motivo e a
 * versão anterior (0 = catálogo, que não é gravado). Só servidor: RLS sem
 * policies.
 */
export const personaVersions = pgTable(
  "persona_versions",
  {
    personaId: text("persona_id")
      .notNull()
      .references(() => personas.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    weights: jsonb("weights").$type<Record<string, number>>().notNull(),
    deckId: text("deck_id").notNull(),
    reason: text("reason").notNull(),
    previousVersion: integer("previous_version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.personaId, t.version] }),
    check("persona_versions_version_check", sql`${t.version} >= 1`),
    check(
      "persona_versions_previous_check",
      sql`${t.previousVersion} >= 0 and ${t.previousVersion} < ${t.version}`,
    ),
    check("persona_versions_weights_check", sql`jsonb_typeof(${t.weights}) = 'object'`),
    check("persona_versions_deck_check", sql`char_length(btrim(${t.deckId})) between 1 and 80`),
    check("persona_versions_reason_check", sql`char_length(btrim(${t.reason})) between 1 and 400`),
  ],
);

/**
 * Medições da régua das personas (#1365), por versão da régua, persona, versão,
 * jogador e bot. Só servidor: RLS sem policies.
 */
export const personaMeasurements = pgTable(
  "persona_measurements",
  {
    rulerVersion: text("ruler_version").notNull(),
    personaId: text("persona_id")
      .notNull()
      .references(() => personas.id, { onDelete: "cascade" }),
    personaVersion: integer("persona_version").notNull(),
    player: text("player").notNull(),
    botLevel: text("bot_level").notNull(),
    deckId: text("deck_id").notNull(),
    games: integer("games").notNull(),
    wins: integer("wins").notNull(),
    unfinished: integer("unfinished").notNull(),
    ciLow: doublePrecision("ci_low").notNull(),
    ciHigh: doublePrecision("ci_high").notNull(),
    avgTurns: doublePrecision("avg_turns").notNull(),
    avgPoints: doublePrecision("avg_points").notNull(),
    avgBotPoints: doublePrecision("avg_bot_points").notNull(),
    roundId: text("round_id"),
    pairs: integer("pairs"),
    botDecks: jsonb("bot_decks").$type<readonly number[]>(),
    deckResults:
      jsonb("deck_results").$type<
        readonly { readonly deckIndex: number; readonly games: number; readonly wins: number }[]
      >(),
    pairedVersion: integer("paired_version"),
    pairedGames: integer("paired_games"),
    pairedDifference: doublePrecision("paired_difference"),
    pairedCiLow: doublePrecision("paired_ci_low"),
    pairedCiHigh: doublePrecision("paired_ci_high"),
    inheritedFromVersion: integer("inherited_from_version"),
    noEffectOnPlay: boolean("no_effect_on_play").notNull().default(false),
    rulerBots: jsonb("ruler_bots").$type<Readonly<Record<string, string>>>(),
    rulerDecks: text("ruler_decks"),
    rulerSeeds: text("ruler_seeds"),
    measuredAt: timestamp("measured_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: "persona_measurements_pk",
      columns: [t.rulerVersion, t.personaId, t.personaVersion, t.player, t.botLevel],
    }),
    check("persona_measurements_version_check", sql`${t.personaVersion} >= 0`),
    check("persona_measurements_player_check", sql`${t.player} in ('heuristic', 'planner')`),
    check(
      "persona_measurements_level_check",
      sql`${t.botLevel} in ('facil', 'normal', 'dificil', 'mestre')`,
    ),
    check(
      "persona_measurements_games_check",
      sql`${t.games} > 0 and ${t.wins} >= 0 and ${t.unfinished} >= 0 and ${t.wins} + ${t.unfinished} <= ${t.games}`,
    ),
    check(
      "persona_measurements_round_id_check",
      sql`${t.roundId} is null or char_length(btrim(${t.roundId})) between 1 and 120`,
    ),
    check("persona_measurements_pairs_check", sql`${t.pairs} is null or ${t.pairs} >= 1`),
    check(
      "persona_measurements_bot_decks_check",
      sql`${t.botDecks} is null or jsonb_typeof(${t.botDecks}) = 'array'`,
    ),
    check(
      "persona_measurements_deck_results_check",
      sql`${t.deckResults} is null or jsonb_typeof(${t.deckResults}) = 'array'`,
    ),
    check(
      "persona_measurements_paired_check",
      sql`((${t.pairedVersion} is null and ${t.pairedGames} is null and ${t.pairedDifference} is null and ${t.pairedCiLow} is null and ${t.pairedCiHigh} is null) or (${t.pairedVersion} is not null and ${t.pairedGames} is not null and ${t.pairedGames} > 0 and ${t.pairedDifference} is not null and ${t.pairedCiLow} is not null and ${t.pairedCiHigh} is not null))`,
    ),
    check(
      "persona_measurements_inherited_check",
      sql`${t.inheritedFromVersion} is null or ${t.inheritedFromVersion} >= 0`,
    ),
    check(
      "persona_measurements_ruler_bots_check",
      sql`${t.rulerBots} is null or jsonb_typeof(${t.rulerBots}) = 'object'`,
    ),
  ],
);

/** Slots de um deck (103): main deck, rune deck, battlefields e sideboard. */
export const DECK_SLOTS = ["main", "rune", "battlefield", "sideboard"] as const;
export type DeckSlot = (typeof DECK_SLOTS)[number];

/** Cópias de uma carta por slot: 1..12 (runas chegam a 12 num rune deck). */
export const DECK_CARD_COUNT_MIN = 1;

/**
 * Deck salvo. `owner_id` é nullable até a F7 (sem auth); já existe para a RLS
 * por dono. Sem FK para `auth.users` de propósito: o schema precisa aplicar num
 * Postgres vazio, sem Supabase.
 */
export const decks = pgTable(
  "decks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id"),
    name: text("name").notNull(),
    legend: text("legend").notNull(),
    champion: text("champion").notNull(),
    format: text("format").notNull().default("standard"),
    isLegal: boolean("is_legal").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("decks_owner_id_idx").on(t.ownerId)],
);

/** Uma linha por (deck, carta, slot); `card_name` é o nome canônico da carta. */
export const deckCards = pgTable(
  "deck_cards",
  {
    deckId: uuid("deck_id")
      .notNull()
      .references(() => decks.id, { onDelete: "cascade" }),
    cardName: text("card_name").notNull(),
    slot: text("slot").notNull(),
    count: integer("count").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.deckId, t.slot, t.cardName] }),
    index("deck_cards_card_name_idx").on(t.cardName),
    check("deck_cards_slot_check", sql`${t.slot} in ('main', 'rune', 'battlefield', 'sideboard')`),
    check("deck_cards_count_check", sql`${t.count} between 1 and 12`),
  ],
);

/**
 * Alt art cosmética por carta do deck (F8 #1019): `print_id` é o
 * `riftbound_id` oficial da impressão escolhida; não altera legalidade, nome,
 * export/import nem o texto do deck. RLS espelha `deck_cards` (dono ou guest).
 */
export const deckCardArts = pgTable(
  "deck_card_arts",
  {
    deckId: uuid("deck_id")
      .notNull()
      .references(() => decks.id, { onDelete: "cascade" }),
    cardName: text("card_name").notNull(),
    printId: text("print_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.deckId, t.cardName] }),
    index("deck_card_arts_deck_id_idx").on(t.deckId),
  ],
);

/**
 * Salas online (F7 I3, seção 5.3): código público único, assentos com nome e
 * hash do token, partida atual e votos de rematch. `expires_at` é o TTL da
 * sala (24 h default); apagar uma sala apaga as partidas em cascata.
 */
export const onlineRooms = pgTable(
  "online_rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    hostSeat: text("host_seat").notNull(),
    seats: jsonb("seats").$type<RoomRecord["seats"]>().notNull(),
    /** Decks escolhidos no lobby por assento (#1119); nullable em salas antigas. */
    seatDecks: jsonb("seat_decks").$type<RoomRecord["seatDecks"]>(),
    practice: boolean("practice").notNull().default(false),
    mode: text("mode").notNull().default("casual"),
    currentMatchId: uuid("current_match_id"),
    rematchVotes: jsonb("rematch_votes")
      .$type<Seat[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    check("online_rooms_host_seat_check", sql`${t.hostSeat} in ('p1', 'p2')`),
    check("online_rooms_rematch_votes_check", sql`jsonb_typeof(${t.rematchVotes}) = 'array'`),
    check("online_rooms_mode_check", sql`${t.mode} in ('casual', 'ranked')`),
    index("online_rooms_expires_at_idx").on(t.expiresAt),
  ],
);

/**
 * Partidas online (F7 I3): config + deckLists + log canônico de intents +
 * seq (guarda atômica de append) + resultado/hash final. `config` é jsonb
 * porque a seed é um uint32 sem sinal e não cabe em `integer`.
 */
export const onlineMatches = pgTable(
  "online_matches",
  {
    id: uuid("id").primaryKey(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => onlineRooms.id, { onDelete: "cascade" }),
    rematchOf: uuid("rematch_of"),
    config: jsonb("config").$type<GameConfigInput>().notNull(),
    deckLists: jsonb("deck_lists").$type<Record<Seat, DeckList>>().notNull(),
    /** Cosméticos por assento e alt art validada (F8 #1019); nullable em partidas antigas. */
    cosmetics:
      jsonb("cosmetics").$type<
        Record<Seat, { readonly playmat: string; readonly cardback: string }>
      >(),
    cardArts: jsonb("card_arts").$type<Record<Seat, Readonly<Record<string, string>>>>(),
    /** Snapshot do deck por assento no início da partida (#1046); nullable em partidas antigas. */
    deckMeta: jsonb("deck_meta").$type<Record<Seat, DeckMeta>>(),
    defsHash: text("defs_hash").notNull(),
    intents: jsonb("intents")
      .$type<Intent[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    undoneIntents: jsonb("undone_intents")
      .$type<Intent[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    seq: integer("seq").notNull().default(0),
    status: text("status").notNull().default("playing"),
    result: jsonb("result").$type<{
      readonly winner: Seat;
      readonly reason: GameEndReason;
    } | null>(),
    finalHash: text("final_hash"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("online_matches_room_created_idx").on(t.roomId, t.createdAt),
    check("online_matches_status_check", sql`${t.status} in ('playing', 'finished')`),
    check("online_matches_seq_check", sql`${t.seq} >= 0`),
  ],
);

/**
 * Histórico persistente de partidas online finalizadas (#1044/#1046): tabela
 * desacoplada de `online_rooms`/`online_matches`/`decks` (sem FK), com PK
 * `match_id` para idempotência. Guarda só metadados e snapshot dos decks;
 * nunca intents/logs nem nome/e-mail dos jogadores.
 */
export const matchHistory = pgTable(
  "match_history",
  {
    matchId: uuid("match_id").primaryKey(),
    roomId: uuid("room_id").notNull(),
    rematchOf: uuid("rematch_of"),
    mode: text("mode").notNull(),
    season: text("season").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }).notNull().defaultNow(),
    durationMs: integer("duration_ms").notNull(),
    endReason: text("end_reason").notNull(),
    winnerSeat: text("winner_seat").notNull(),
    p1AccountId: uuid("p1_account_id"),
    p2AccountId: uuid("p2_account_id"),
    /** Marca interna de persona por assento (#1316): nunca sai em API pública. */
    p1PersonaId: text("p1_persona_id"),
    p2PersonaId: text("p2_persona_id"),
    /** Conta vencedora; `null` quando o vencedor é uma persona. */
    winnerAccountId: uuid("winner_account_id"),
    p1DeckSource: text("p1_deck_source").notNull(),
    p1DeckId: uuid("p1_deck_id"),
    p1DeckName: text("p1_deck_name").notNull(),
    p1Legend: text("p1_legend").notNull(),
    p1Champion: text("p1_champion").notNull(),
    p2DeckSource: text("p2_deck_source").notNull(),
    p2DeckId: uuid("p2_deck_id"),
    p2DeckName: text("p2_deck_name").notNull(),
    p2Legend: text("p2_legend").notNull(),
    p2Champion: text("p2_champion").notNull(),
    /** Detalhes do meta (#1282); nullable para partidas antigas. */
    firstPlayer: text("first_player"),
    turns: integer("turns"),
    p1Score: integer("p1_score"),
    p2Score: integer("p2_score"),
    p1Battlefield: text("p1_battlefield"),
    p2Battlefield: text("p2_battlefield"),
    p1OpeningHand: jsonb("p1_opening_hand").$type<readonly string[] | null>(),
    p2OpeningHand: jsonb("p2_opening_hand").$type<readonly string[] | null>(),
    p1MulliganReturned: jsonb("p1_mulligan_returned").$type<readonly string[] | null>(),
    p2MulliganReturned: jsonb("p2_mulligan_returned").$type<readonly string[] | null>(),
    p1HandKept: jsonb("p1_hand_kept").$type<readonly string[] | null>(),
    p2HandKept: jsonb("p2_hand_kept").$type<readonly string[] | null>(),
    detailsRecordedAt: timestamp("details_recorded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("match_history_mode_check", sql`${t.mode} in ('casual', 'ranked')`),
    check("match_history_season_check", sql`${t.season} ~ '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check("match_history_duration_check", sql`${t.durationMs} >= 0`),
    check("match_history_end_reason_check", sql`${t.endReason} in ('concede', 'victory')`),
    check("match_history_winner_seat_check", sql`${t.winnerSeat} in ('p1', 'p2')`),
    check(
      "match_history_first_player_check",
      sql`${t.firstPlayer} is null or ${t.firstPlayer} in ('p1', 'p2')`,
    ),
    check("match_history_turns_check", sql`${t.turns} is null or ${t.turns} >= 0`),
    check("match_history_p1_score_check", sql`${t.p1Score} is null or ${t.p1Score} >= 0`),
    check("match_history_p2_score_check", sql`${t.p2Score} is null or ${t.p2Score} >= 0`),
    check(
      "match_history_p1_battlefield_check",
      sql`${t.p1Battlefield} is null or length(btrim(${t.p1Battlefield})) > 0`,
    ),
    check(
      "match_history_p2_battlefield_check",
      sql`${t.p2Battlefield} is null or length(btrim(${t.p2Battlefield})) > 0`,
    ),
    check(
      "match_history_p1_opening_hand_check",
      sql`${t.p1OpeningHand} is null or jsonb_typeof(${t.p1OpeningHand}) = 'array'`,
    ),
    check(
      "match_history_p2_opening_hand_check",
      sql`${t.p2OpeningHand} is null or jsonb_typeof(${t.p2OpeningHand}) = 'array'`,
    ),
    check(
      "match_history_p1_mulligan_returned_check",
      sql`${t.p1MulliganReturned} is null or jsonb_typeof(${t.p1MulliganReturned}) = 'array'`,
    ),
    check(
      "match_history_p2_mulligan_returned_check",
      sql`${t.p2MulliganReturned} is null or jsonb_typeof(${t.p2MulliganReturned}) = 'array'`,
    ),
    check(
      "match_history_p1_hand_kept_check",
      sql`${t.p1HandKept} is null or jsonb_typeof(${t.p1HandKept}) = 'array'`,
    ),
    check(
      "match_history_p2_hand_kept_check",
      sql`${t.p2HandKept} is null or jsonb_typeof(${t.p2HandKept}) = 'array'`,
    ),
    check(
      "match_history_accounts_check",
      sql`${t.p1AccountId} is null or ${t.p2AccountId} is null or ${t.p1AccountId} <> ${t.p2AccountId}`,
    ),
    check(
      "match_history_winner_account_check",
      sql`(${t.winnerSeat} = 'p1' and ${t.winnerAccountId} is not distinct from ${t.p1AccountId}) or (${t.winnerSeat} = 'p2' and ${t.winnerAccountId} is not distinct from ${t.p2AccountId})`,
    ),
    check(
      "match_history_p1_persona_check",
      sql`(${t.p1PersonaId} is null and ${t.p1AccountId} is not null) or (${t.p1PersonaId} is not null and ${t.p1AccountId} is null and char_length(btrim(${t.p1PersonaId})) between 1 and 80) or (${t.p1PersonaId} is null and ${t.p1AccountId} is null)`,
    ),
    check(
      "match_history_p2_persona_check",
      sql`(${t.p2PersonaId} is null and ${t.p2AccountId} is not null) or (${t.p2PersonaId} is not null and ${t.p2AccountId} is null and char_length(btrim(${t.p2PersonaId})) between 1 and 80) or (${t.p2PersonaId} is null and ${t.p2AccountId} is null)`,
    ),
    check(
      "match_history_personas_check",
      sql`${t.p1PersonaId} is null or ${t.p2PersonaId} is null or ${t.p1PersonaId} <> ${t.p2PersonaId}`,
    ),
    check(
      "match_history_p1_deck_source_check",
      sql`${t.p1DeckSource} in ('starter', 'saved', 'custom')`,
    ),
    check(
      "match_history_p2_deck_source_check",
      sql`${t.p2DeckSource} in ('starter', 'saved', 'custom')`,
    ),
    check(
      "match_history_p1_deck_name_check",
      sql`length(btrim(${t.p1DeckName})) > 0 and length(btrim(${t.p1Legend})) > 0 and length(btrim(${t.p1Champion})) > 0`,
    ),
    check(
      "match_history_p2_deck_name_check",
      sql`length(btrim(${t.p2DeckName})) > 0 and length(btrim(${t.p2Legend})) > 0 and length(btrim(${t.p2Champion})) > 0`,
    ),
    index("match_history_p1_finished_idx").on(t.p1AccountId, t.finishedAt.desc(), t.matchId.desc()),
    index("match_history_p2_finished_idx").on(t.p2AccountId, t.finishedAt.desc(), t.matchId.desc()),
    index("match_history_finished_idx").on(t.finishedAt.desc(), t.matchId.desc()),
    index("match_history_mode_finished_idx").on(t.mode, t.finishedAt.desc()),
    index("match_history_season_mode_idx").on(t.season, t.mode),
    index("match_history_p1_persona_idx").on(t.p1PersonaId, t.finishedAt.desc()),
    index("match_history_p2_persona_idx").on(t.p2PersonaId, t.finishedAt.desc()),
  ],
);

/**
 * Snapshot da lista usada por partida e assento (#1282), consultável por
 * carta: uma linha por (partida, assento, seção, carta) com as cópias. Fica
 * atrás de RLS sem policies como `match_history`; nunca aparece em API/tela.
 */
export const matchHistoryDeckCards = pgTable(
  "match_history_deck_cards",
  {
    matchId: uuid("match_id")
      .notNull()
      .references(() => matchHistory.matchId, { onDelete: "cascade" }),
    seat: text("seat").notNull(),
    section: text("section").notNull(),
    cardName: text("card_name").notNull(),
    copies: integer("copies").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.matchId, t.seat, t.section, t.cardName] }),
    check("match_history_deck_cards_seat_check", sql`${t.seat} in ('p1', 'p2')`),
    check(
      "match_history_deck_cards_section_check",
      sql`${t.section} in ('main', 'rune', 'battlefield')`,
    ),
    check("match_history_deck_cards_copies_check", sql`${t.copies} between 1 and 99`),
    check("match_history_deck_cards_card_name_check", sql`length(btrim(${t.cardName})) > 0`),
    index("match_history_deck_cards_card_name_idx").on(t.cardName, t.section),
  ],
);

/**
 * Replay de uma partida online terminada (#1364), no formato de
 * `src/lib/sim/replay/format.ts`. Sobrevive à sala; só o servidor lê e escreve
 * (RLS ligada, sem policy). Nunca guarda conta nem marca de persona.
 */
/** Colunas que existem desde a 0018; `match-replays.ts` as usa sem a 0021. */
export const matchReplayColumns = () => ({
  matchId: uuid("match_id")
    .primaryKey()
    .references(() => matchHistory.matchId, { onDelete: "cascade" }),
  formatVersion: integer("format_version").notNull(),
  config: jsonb("config").$type<MatchReplay["config"]>().notNull(),
  players: jsonb("players").$type<MatchReplay["players"]>().notNull(),
  deckLists: jsonb("deck_lists").$type<MatchReplay["deckLists"]>().notNull(),
  cosmetics: jsonb("cosmetics").$type<MatchReplay["cosmetics"]>(),
  cardArts: jsonb("card_arts").$type<MatchReplay["cardArts"]>(),
  intents: jsonb("intents").$type<MatchReplay["intents"]>().notNull(),
  defsHash: text("defs_hash").notNull(),
  finalHash: text("final_hash").notNull(),
  engineVersion: text("engine_version").notNull(),
  checkpoints: jsonb("checkpoints").$type<MatchReplay["checkpoints"]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });

export const matchReplays = pgTable("match_replays", {
  ...matchReplayColumns(),
  /** Os passos prontos da linha do tempo, comprimidos (0021, #1440); opcional. */
  frozenSteps: bytea("frozen_steps"),
});

/**
 * Jogo de uma melhor de 3 (#1487, 0024): liga a linha do histórico à série.
 * Opcional, escrita só pelo servidor (RLS ligada, sem policy).
 */
export const matchSeriesGames = pgTable(
  "match_series_games",
  {
    matchId: uuid("match_id")
      .primaryKey()
      .references(() => matchHistory.matchId, { onDelete: "cascade" }),
    seriesId: uuid("series_id").notNull(),
    game: integer("game").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("match_series_games_series_id_idx").on(t.seriesId),
    check("match_series_games_game_check", sql`${t.game} >= 1`),
  ],
);

/**
 * Perfil Ranked por conta e temporada UTC (`YYYY-MM`, F8 #1008). Cada mês tem
 * sua própria linha (reset para 1500 ao virar o mês, #1178) e as linhas anteriores
 * ficam preservadas para o registro/leaderboard da temporada. O servidor
 * (service role/owner) é o único que lê e escreve; RLS fica ligada sem policy.
 */
export const rankedProfiles = pgTable(
  "ranked_profiles",
  {
    accountId: uuid("account_id").notNull(),
    season: text("season").notNull(),
    rating: integer("rating").notNull().default(1500),
    peakRating: integer("peak_rating").notNull().default(1500),
    games: integer("games").notNull().default(0),
    wins: integer("wins").notNull().default(0),
    losses: integer("losses").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.season] }),
    check("ranked_profiles_season_check", sql`${t.season} ~ '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check(
      "ranked_profiles_rating_check",
      sql`${t.rating} between 100 and 1000000 and ${t.peakRating} between 100 and 1000000`,
    ),
    check("ranked_profiles_peak_check", sql`${t.peakRating} >= ${t.rating}`),
    check(
      "ranked_profiles_counts_check",
      sql`${t.games} >= 0 and ${t.wins} >= 0 and ${t.losses} >= 0 and ${t.games} = ${t.wins} + ${t.losses}`,
    ),
    index("ranked_profiles_season_rating_idx").on(t.season, t.rating),
  ],
);

/**
 * Registro autoritativo de cada partida Ranked finalizada (F8 #1008):
 * `match_id` é a chave primária, então reconectar/rematch/double-finalize
 * nunca aplicam o resultado duas vezes. Guarda season, contas, vencedor,
 * motivo e ratings antes/depois.
 */
export const rankedMatches = pgTable(
  "ranked_matches",
  {
    matchId: uuid("match_id").primaryKey(),
    season: text("season").notNull(),
    accountP1: uuid("account_p1").notNull(),
    accountP2: uuid("account_p2").notNull(),
    winnerSeat: text("winner_seat").notNull(),
    winnerAccountId: uuid("winner_account_id").notNull(),
    reason: text("reason").notNull(),
    p1RatingBefore: integer("p1_rating_before").notNull(),
    p1RatingAfter: integer("p1_rating_after").notNull(),
    p2RatingBefore: integer("p2_rating_before").notNull(),
    p2RatingAfter: integer("p2_rating_after").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("ranked_matches_season_check", sql`${t.season} ~ '^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check("ranked_matches_winner_seat_check", sql`${t.winnerSeat} in ('p1', 'p2')`),
    check("ranked_matches_reason_check", sql`${t.reason} in ('concede', 'victory')`),
    check("ranked_matches_accounts_check", sql`${t.accountP1} <> ${t.accountP2}`),
    check(
      "ranked_matches_winner_account_check",
      sql`(${t.winnerSeat} = 'p1' and ${t.winnerAccountId} = ${t.accountP1}) or (${t.winnerSeat} = 'p2' and ${t.winnerAccountId} = ${t.accountP2})`,
    ),
    check(
      "ranked_matches_ratings_check",
      sql`${t.p1RatingBefore} between 100 and 1000000 and ${t.p1RatingAfter} between 100 and 1000000 and ${t.p2RatingBefore} between 100 and 1000000 and ${t.p2RatingAfter} between 100 and 1000000`,
    ),
    index("ranked_matches_season_created_idx").on(t.season, t.createdAt),
    index("ranked_matches_account_p1_idx").on(t.accountP1),
    index("ranked_matches_account_p2_idx").on(t.accountP2),
  ],
);

/**
 * Feedback e bug reports (#1210): o usuário cria e lê os seus; o admin
 * (allowlist `ADMIN_EMAILS` no servidor e `app.admin_emails` na RLS) lê todos
 * e atualiza status/resposta/issue do GitHub. `context` guarda o snapshot
 * estruturado do bug report (turno/fase/placar/log redigido).
 */
export const feedback = pgTable(
  "feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    type: text("type").$type<FeedbackType>().notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    screenshotUrl: text("screenshot_url"),
    status: text("status").$type<FeedbackStatus>().notNull().default("open"),
    adminResponse: text("admin_response"),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    respondedBy: uuid("responded_by"),
    githubIssueUrl: text("github_issue_url"),
    githubIssueNumber: integer("github_issue_number"),
    context: jsonb("context").$type<BugReportContext | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("feedback_type_check", sql`${t.type} in ('bug', 'feedback')`),
    check("feedback_status_check", sql`${t.status} in ('open', 'resolved', 'closed')`),
    check(
      "feedback_title_check",
      sql`char_length(btrim(${t.title})) > 0 and char_length(${t.title}) <= 200`,
    ),
    check(
      "feedback_description_check",
      sql`char_length(btrim(${t.description})) > 0 and char_length(${t.description}) <= 5000`,
    ),
    check(
      "feedback_admin_response_check",
      sql`${t.adminResponse} is null or (char_length(btrim(${t.adminResponse})) > 0 and char_length(${t.adminResponse}) <= 5000)`,
    ),
    check(
      "feedback_github_issue_check",
      sql`(${t.githubIssueUrl} is null and ${t.githubIssueNumber} is null) or (${t.githubIssueUrl} is not null and ${t.githubIssueNumber} is not null and ${t.githubIssueNumber} > 0)`,
    ),
    index("feedback_user_created_idx").on(t.userId, t.createdAt.desc()),
    index("feedback_status_created_idx").on(t.status, t.createdAt.desc()),
    index("feedback_created_idx").on(t.createdAt.desc()),
  ],
);

/**
 * Convites por link (#1320): o admin cria um link de uso único para uma pessoa;
 * o token só existe em claro na resposta da criação, no banco fica o SHA-256.
 * Tabela com RLS sem policies e sem grants para anon/authenticated (migration
 * 0015): só o servidor (service key/postgres) lê e escreve.
 */
export const accountInvites = pgTable(
  "account_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    label: text("label"),
    email: text("email"),
    userId: uuid("user_id"),
    createdBy: uuid("created_by").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("account_invites_token_hash_check", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check(
      "account_invites_label_check",
      sql`${t.label} is null or (char_length(btrim(${t.label})) between 1 and 80)`,
    ),
    check(
      "account_invites_email_check",
      sql`${t.email} is null or (char_length(btrim(${t.email})) between 3 and 254)`,
    ),
    check("account_invites_state_check", sql`${t.joinedAt} is null or ${t.canceledAt} is null`),
    check("account_invites_expiry_check", sql`${t.expiresAt} > ${t.createdAt}`),
    index("account_invites_created_at_idx").on(t.createdAt.desc()),
  ],
);
