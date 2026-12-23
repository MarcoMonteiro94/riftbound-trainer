import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
const MIGRATION = path.resolve(
  __dirname,
  "../../supabase/migrations/0022_drop_guest_decks_1463.sql",
);

let testDb: TestDatabase;
let sql: postgres.Sql;

beforeAll(async () => {
  testDb = await createTestDatabase("rb_guest_decks", { url });
  sql = testDb.sql;
});

afterAll(async () => {
  await testDb?.drop();
});

async function asRole<T>(
  role: "authenticated" | "anon" | "service_role",
  userId: string | null,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  return sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${role}`);
    if (userId !== null) {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId })}, true)`;
    }
    return fn(tx);
  }) as Promise<T>;
}

async function createAuthUser(): Promise<string> {
  const id = randomUUID();
  await sql`insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${`${id.slice(0, 8)}@guest-decks.gg`}, '{}'::jsonb)`;
  return id;
}

async function createGuestDeck() {
  const [deck] = await sql<{ id: string }[]>`
    insert into decks (owner_id, name, legend, champion) values (null, 'Guest deck', 'L', 'C') returning id
  `;
  await sql`insert into deck_cards (deck_id, card_name, slot, count) values (${deck!.id}, 'Incinerate', 'main', 4)`;
  await sql`insert into deck_card_arts (deck_id, card_name, print_id) values (${deck!.id}, 'Incinerate', 'ogn-003-024')`;
  return deck!.id;
}

describe("0022 drops guest access to decks (#1463)", () => {
  it("removes the three guest policies", async () => {
    const rows = await sql<{ policyname: string }[]>`
      select policyname from pg_policies
      where schemaname = 'public'
        and policyname in ('decks_select_guest', 'deck_cards_select_guest', 'deck_card_arts_select_guest')
    `;
    expect(rows).toEqual([]);
  });

  it("denies anon reads on decks, deck_cards and deck_card_arts even with an ownerless deck", async () => {
    const guestDeck = await createGuestDeck();
    expect(guestDeck).toBeTruthy();

    for (const table of ["decks", "deck_cards", "deck_card_arts"] as const) {
      await expect(
        asRole("anon", null, (tx) => tx.unsafe(`select * from ${table}`)),
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("keeps the owner's read/write/delete on their own deck through authenticated", async () => {
    const owner = await createAuthUser();

    const inserted = await asRole(
      "authenticated",
      owner,
      (tx) =>
        tx`insert into decks (owner_id, name, legend, champion) values (${owner}, 'Owned deck', 'L', 'C') returning id`,
    );
    expect(inserted).toHaveLength(1);
    const deckId = inserted[0]!.id;

    await asRole(
      "authenticated",
      owner,
      (tx) =>
        tx`insert into deck_cards (deck_id, card_name, slot, count) values (${deckId}, 'Incinerate', 'main', 4)`,
    );
    await asRole(
      "authenticated",
      owner,
      (tx) =>
        tx`insert into deck_card_arts (deck_id, card_name, print_id) values (${deckId}, 'Incinerate', 'ogn-003-024')`,
    );

    const read = await asRole(
      "authenticated",
      owner,
      (tx) =>
        tx`select d.id, c.card_name, a.print_id
           from decks d
           join deck_cards c on c.deck_id = d.id
           join deck_card_arts a on a.deck_id = d.id
           where d.id = ${deckId}`,
    );
    expect(read).toHaveLength(1);
    expect(read[0]).toMatchObject({ id: deckId, card_name: "Incinerate", print_id: "ogn-003-024" });

    const updated = await asRole(
      "authenticated",
      owner,
      (tx) => tx`update decks set name = 'Renamed' where id = ${deckId} returning name`,
    );
    expect(updated).toEqual([{ name: "Renamed" }]);

    const deleted = await asRole(
      "authenticated",
      owner,
      (tx) => tx`delete from decks where id = ${deckId} returning id`,
    );
    expect(deleted).toEqual([{ id: deckId }]);
    const cards = await asRole(
      "authenticated",
      owner,
      (tx) => tx`select card_name from deck_cards where deck_id = ${deckId}`,
    );
    expect(cards).toEqual([]);
    const arts = await asRole(
      "authenticated",
      owner,
      (tx) => tx`select card_name from deck_card_arts where deck_id = ${deckId}`,
    );
    expect(arts).toEqual([]);
  });

  it("can run the migration twice without error", async () => {
    const text = await readFile(MIGRATION, "utf8");
    const statements = text
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter((s) => s !== "");
    for (const statement of statements) {
      await sql.unsafe(statement);
    }
  });
});
