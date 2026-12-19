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
