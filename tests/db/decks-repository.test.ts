import { randomUUID } from "node:crypto";
import path from "node:path";
import { eq } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createDeckHandler,
  deleteDeckHandler,
  getDeckHandler,
  listDecksHandler,
  updateDeckHandler,
} from "@/app/decks/deck-handlers";
import { createDeck, deleteDeck, getDeck, listDecks, updateDeck } from "@/lib/db/decks";
import { deckCards } from "@/lib/db/schema";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set: `pnpm test:db` needs a Postgres (see .env.example)");
}

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const dbName = `rb_test_${randomUUID().replaceAll("-", "")}`;

function withDatabase(base: string, name: string): string {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
}

let admin: postgres.Sql;
let sql: postgres.Sql;
let db: NodePgDatabase;
let pool: Pool;
const getDb = () => db;

beforeAll(async () => {
  admin = postgres(url, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${dbName}`);
  sql = postgres(withDatabase(url, dbName), { max: 1, onnotice: () => {} });
  pool = new Pool({ connectionString: withDatabase(url, dbName), max: 1 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: MIGRATIONS });
});

afterAll(async () => {
  await pool?.end();
  await sql?.end();
  await admin?.unsafe(`drop database if exists ${dbName} with (force)`);
  await admin?.end();
});

const byName = <T extends { name: string }>(items: readonly T[]) =>
  [...items].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

/** Drops copies from the end of the list until `total` cards remain. */
function trimTo(entries: readonly { name: string; count: number }[], total: number) {
  const out: { name: string; count: number }[] = [];
  let left = total;
  for (const e of byName(entries)) {
    if (left <= 0) break;
    const count = Math.min(e.count, left);
    out.push({ name: e.name, count });
    left -= count;
  }
  return out;
}

/** A starter deck cut to 40 cards with the Chosen Champion (39 in mainDeck): legal. */
function legalList(mainDeckSize = 39): DeckList {
  const { legend, champion, mainDeck, runes, battlefields } = STARTER_DECKS[0]!;
  return {
    legend,
    champion,
    mainDeck: trimTo(mainDeck, mainDeckSize),
    runes: byName(runes),
    battlefields: [...battlefields].sort(),
  };
}

/** One card short: 39 with the Chosen Champion, so `is_legal = false`. */
const shortList = () => legalList(38);

describe("deck repository", () => {
  it("createDeck then getDeck returns the same DeckList", async () => {
    const list: DeckList = { ...legalList(), sideboard: [{ name: "Aaa Side", count: 2 }] };
    const created = await createDeck(db, { name: "Roundtrip", list, isLegal: true });
    const read = await getDeck(db, created.id);
    expect(read?.list).toEqual(list);
    expect(read).toMatchObject({ name: "Roundtrip", legend: list.legend, champion: list.champion });
  });

  it("omits the sideboard when there is none and keeps repeated battlefields", async () => {
    const list: DeckList = { ...legalList(), battlefields: ["Bf A", "Bf A", "Bf B"] };
    const created = await createDeck(db, { name: "Dupes", list, isLegal: false });
    const read = await getDeck(db, created.id);
    expect(read?.list).toEqual(list);
    expect(read?.list).not.toHaveProperty("sideboard");
  });

  it("getDeck and deleteDeck on an unknown id", async () => {
    const id = randomUUID();
    expect(await getDeck(db, id)).toBeNull();
    expect(await deleteDeck(db, id)).toBe(false);
    expect(await updateDeck(db, id, { name: "x", list: legalList(), isLegal: true })).toBeNull();
  });

  it("listDecks returns the summaries, most recently updated first", async () => {
    const a = await createDeck(db, { name: "List A", list: legalList(), isLegal: true });
    const b = await createDeck(db, { name: "List B", list: legalList(), isLegal: true });
    await updateDeck(db, a.id, { name: "List A2", list: legalList(), isLegal: true });
    const names = (await listDecks(db)).map((d) => d.name);
    expect(names.indexOf("List A2")).toBeLessThan(names.indexOf("List B"));
    expect(names).not.toContain("List A");
    expect(b.id).toBeDefined();
  });

  it("updateDeck replaces the cards and bumps updated_at", async () => {
    const created = await createDeck(db, { name: "Before", list: legalList(), isLegal: true });
    const next = shortList();
    const updated = await updateDeck(db, created.id, { name: "After", list: next, isLegal: false });
    expect(updated?.name).toBe("After");
    expect(updated?.isLegal).toBe(false);
    expect(updated?.list).toEqual(next);
    expect(updated!.updatedAt.getTime()).toBeGreaterThanOrEqual(created.updatedAt.getTime());
  });

  it("an updateDeck that fails midway leaves the deck as it was (transaction)", async () => {
    const original = legalList();
    const created = await createDeck(db, { name: "Atomic", list: original, isLegal: true });
    // 13 copies break deck_cards_count_check after the old cards were deleted.
    const broken: DeckList = { ...original, mainDeck: [{ name: "Zzz Broken", count: 13 }] };
    await expect(
      updateDeck(db, created.id, { name: "Renamed", list: broken, isLegal: false }),
    ).rejects.toThrow();
    const read = await getDeck(db, created.id);
    expect(read?.name).toBe("Atomic");
    expect(read?.isLegal).toBe(true);
    expect(read?.list).toEqual(original);
  });

  it("deleteDeck removes the deck and its cards", async () => {
    const created = await createDeck(db, { name: "Gone", list: legalList(), isLegal: true });
    expect(await deleteDeck(db, created.id)).toBe(true);
    expect(await getDeck(db, created.id)).toBeNull();
    expect(await db.select().from(deckCards).where(eq(deckCards.deckId, created.id))).toHaveLength(
      0,
    );
  });
});

describe("deck action handlers", () => {
  it("saves and reloads a legal 40-card deck, then removes it from the list", async () => {
    const list = legalList();
    const result = await createDeckHandler(getDb, { name: "Legal", list });
    if (!result.ok) throw new Error(result.error);
    const { id } = result.value.deck;
    expect(result.value.issues).toEqual([]);
    expect(await getDeckHandler(getDb, id)).toMatchObject({
      ok: true,
      value: { name: "Legal", list, isLegal: true },
    });
    const listedBefore = await listDecksHandler(getDb);
    expect(listedBefore.ok && listedBefore.value).toContainEqual(expect.objectContaining({ id }));
    expect(await deleteDeckHandler(getDb, id)).toEqual({ ok: true, value: null });
    const listedAfter = await listDecksHandler(getDb);
    expect(listedAfter.ok && listedAfter.value).not.toContainEqual(expect.objectContaining({ id }));
  });

  it("saves a 39-card deck as a draft with is_legal = false", async () => {
    const result = await createDeckHandler(getDb, { name: "Draft", list: shortList() });
    if (!result.ok) throw new Error(result.error);
    expect(result.value.deck.isLegal).toBe(false);
    expect(result.value.issues.map((i) => i.code)).toContain("main-deck-size");
    const read = await getDeckHandler(getDb, result.value.deck.id);
    expect(read.ok && read.value.isLegal).toBe(false);
  });

  it("updateDeckHandler recomputes is_legal", async () => {
    const created = await createDeckHandler(getDb, { name: "Flip", list: legalList() });
    if (!created.ok) throw new Error(created.error);
    const id = created.value.deck.id;
    const draft = await updateDeckHandler(getDb, { id, name: "Flip", list: shortList() });
    expect(draft.ok && draft.value.deck.isLegal).toBe(false);
    const fixed = await updateDeckHandler(getDb, { id, name: "Flip", list: legalList() });
    expect(fixed.ok && fixed.value.deck.isLegal).toBe(true);
  });

  it("rejects more than 12 copies per slot instead of hitting the check constraint", async () => {
    const list: DeckList = { ...legalList(), mainDeck: [{ name: "Zzz", count: 13 }] };
    const result = await createDeckHandler(getDb, { name: "Too many", list });
    expect(result).toMatchObject({ ok: false });
  });

  it("reports a missing deck", async () => {
    const id = randomUUID();
    expect(await getDeckHandler(getDb, id)).toEqual({
      ok: false,
      code: "not_found",
      error: "Deck not found.",
    });
    expect(await deleteDeckHandler(getDb, id)).toEqual({
      ok: false,
      code: "not_found",
      error: "Deck not found.",
    });
    expect(await updateDeckHandler(getDb, { id, name: "x", list: legalList() })).toEqual({
      ok: false,
      code: "not_found",
      error: "Deck not found.",
    });
  });
});
