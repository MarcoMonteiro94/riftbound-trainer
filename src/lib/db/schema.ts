/**
 * Drizzle schema. Tables land here as features need them; run
 * `pnpm db:generate` to emit a migration into supabase/migrations.
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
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
import type { RoomRecord } from "../sim/online/store";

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

/** Slots de um deck (103): main deck, rune deck, battlefields e sideboard. */
export const DECK_SLOTS = ["main", "rune", "battlefield", "sideboard"] as const;
export type DeckSlot = (typeof DECK_SLOTS)[number];

/** Cópias de uma carta por slot: 1..12 (runas chegam a 12 num rune deck). */
export const DECK_CARD_COUNT_MIN = 1;
export const DECK_CARD_COUNT_MAX = 12;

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
 * Perfil Ranked por conta e temporada UTC (`YYYY-MM`, F8 #1008). Cada mês tem
 * sua própria linha (reset para 1200 ao virar o mês) e as linhas anteriores
 * ficam preservadas para o registro/leaderboard da temporada. O servidor
 * (service role/owner) é o único que lê e escreve; RLS fica ligada sem policy.
 */
export const rankedProfiles = pgTable(
  "ranked_profiles",
  {
    accountId: uuid("account_id").notNull(),
    season: text("season").notNull(),
    rating: integer("rating").notNull().default(1200),
    peakRating: integer("peak_rating").notNull().default(1200),
    games: integer("games").notNull().default(0),
    wins: integer("wins").notNull().default(0),
    losses: integer("losses").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.season] }),
    check("ranked_profiles_season_check", sql`${t.season} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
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
    check("ranked_matches_season_check", sql`${t.season} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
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
