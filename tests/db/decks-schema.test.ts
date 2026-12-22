import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deckCards, decks } from "@/lib/db/schema";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();

let testDb: TestDatabase;
let sql: postgres.Sql;
let db: NodePgDatabase;

// Cada execução usa um banco novo e vazio: prova que as migrations aplicam do zero.
beforeAll(async () => {
  testDb = await createTestDatabase("rb_test", { url });
  sql = testDb.sql;
  db = testDb.db;
});

afterAll(async () => {
  await testDb?.drop();
});

async function newDeck() {
  const [deck] = await db
    .insert(decks)
    .values({ name: "Test deck", legend: "Some Legend", champion: "Some Champion" })
    .returning();
  return deck!;
}

describe("decks schema", () => {
  it("applies the migrations from scratch on an empty Postgres", async () => {
    const rows = await sql<{ table_name: string }[]>`
      select table_name from information_schema.tables
      where table_schema = 'public' and table_name in ('decks', 'deck_cards')
      order by table_name`;
    expect(rows.map((r) => r.table_name)).toEqual(["deck_cards", "decks"]);
  });

  it("defaults owner_id to null, format to standard and is_legal to false", async () => {
    const deck = await newDeck();
    expect(deck.ownerId).toBeNull();
    expect(deck.format).toBe("standard");
    expect(deck.isLegal).toBe(false);
    expect(deck.createdAt).toBeInstanceOf(Date);
    expect(deck.updatedAt).toBeInstanceOf(Date);
  });

  it("deleting a deck deletes its cards (cascade)", async () => {
    const deck = await newDeck();
    const other = await newDeck();
    await db.insert(deckCards).values([
      { deckId: deck.id, cardName: "Card A", slot: "main", count: 3 },
      { deckId: deck.id, cardName: "Card B", slot: "sideboard", count: 1 },
      { deckId: other.id, cardName: "Card A", slot: "main", count: 2 },
    ]);

    await db.delete(decks).where(eq(decks.id, deck.id));

    expect(await db.select().from(deckCards).where(eq(deckCards.deckId, deck.id))).toHaveLength(0);
    expect(await db.select().from(deckCards).where(eq(deckCards.deckId, other.id))).toHaveLength(1);
  });

  it.each([0, 13, -1])("rejects count %i (outside 1..12)", async (count) => {
    const deck = await newDeck();
    await expect(
      db.insert(deckCards).values({ deckId: deck.id, cardName: "Card A", slot: "main", count }),
    ).rejects.toThrow();
  });

  it.each([1, 12])("accepts count %i (range bounds)", async (count) => {
    const deck = await newDeck();
    await db.insert(deckCards).values({ deckId: deck.id, cardName: "Card A", slot: "main", count });
  });

  it("rejects an invalid slot", async () => {
    const deck = await newDeck();
    await expect(
      db.insert(deckCards).values({ deckId: deck.id, cardName: "Card A", slot: "hand", count: 1 }),
    ).rejects.toThrow();
  });

  it.each(["main", "rune", "battlefield", "sideboard"])("accepts slot %s", async (slot) => {
    const deck = await newDeck();
    await db.insert(deckCards).values({ deckId: deck.id, cardName: "Card A", slot, count: 1 });
  });

  it("rejects cards for a deck that does not exist and duplicate (deck, slot, card)", async () => {
    await expect(
      db
        .insert(deckCards)
        .values({ deckId: randomUUID(), cardName: "Card A", slot: "main", count: 1 }),
    ).rejects.toThrow();

    const deck = await newDeck();
    const row = { deckId: deck.id, cardName: "Card A", slot: "main", count: 1 };
    await db.insert(deckCards).values(row);
    await expect(db.insert(deckCards).values(row)).rejects.toThrow();
  });
});
