/**
 * Drizzle schema skeleton. Tables land here as features need them; run
 * `pnpm db:generate` to emit a migration into supabase/migrations.
 */
import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** Placeholder so the schema and the first migration are not empty. */
export const decks = pgTable("decks", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
