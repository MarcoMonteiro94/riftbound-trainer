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
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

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
