import { randomUUID } from "node:crypto";
import path from "node:path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDeck, deleteDeck, getDeck, listSavedDecks, updateDeck } from "@/lib/db/decks";
import { getProfile, updateCosmetics } from "@/lib/db/profiles";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set: `pnpm test:db` needs a Postgres (see .env.example)");
}

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const dbName = `rb_cosmetics_${randomUUID().replaceAll("-", "")}`;

function withDatabase(base: string, name: string): string {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
}

let admin: postgres.Sql;
let sql: postgres.Sql;
let db: NodePgDatabase;
let pool: Pool;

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

async function createAuthUser() {
  const id = randomUUID();
  const email = `${id.slice(0, 8)}@cosmetics.gg`;
  await sql`insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${email}, '{}'::jsonb)`;
  return { id, email };
}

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

const starter = STARTER_DECKS[0]!;
const legalList: DeckList = {
  legend: starter.legend,
  champion: starter.champion,
  mainDeck: starter.mainDeck.map(({ name, count }) => ({ name, count })),
  runes: starter.runes.map(({ name, count }) => ({ name, count })),
  battlefields: [...starter.battlefields],
};
const ALT_ART = { "Traveling Merchant": "ogn-185-298" };

describe("profiles cosmetics and premium (#1019)", () => {
  it("defaults to Archive Gold and lets only premium owners update their own cosmetics", async () => {
    const owner = await createAuthUser();
    const other = await createAuthUser();
    expect(await getProfile(db, owner.id)).toMatchObject({
      playmatId: "playmat-archive-gold",
      cardbackId: "cardback-archive-gold",
      premium: false,
    });

    // Free account cannot save through the owner role (RLS/guard).
    await expect(
      asRole(
        "authenticated",
        owner.id,
        (tx) =>
          tx`update profiles set playmat_id = 'playmat-fury', cardback_id = 'cardback-chaos' where id = ${owner.id}`,
      ),
    ).rejects.toThrow(/cosmetics require premium/);

    // Granting premium lets the owner update only the granted column.
    await asRole(
      "service_role",
      null,
      (tx) => tx`update profiles set premium = true where id = ${owner.id}`,
    );
    await asRole(
      "authenticated",
      owner.id,
      (tx) =>
        tx`update profiles set playmat_id = 'playmat-fury', cardback_id = 'cardback-chaos' where id = ${owner.id}`,
    );
    expect(await getProfile(db, owner.id)).toMatchObject({
      premium: true,
      playmatId: "playmat-fury",
      cardbackId: "cardback-chaos",
    });

    // Repository path used by the server action.
    expect(
      await updateCosmetics(db, owner.id, { playmat: "playmat-calm", cardback: "cardback-mind" }),
    ).toMatchObject({ playmatId: "playmat-calm", cardbackId: "cardback-mind" });

    // Cross-owner writes affect nothing.
    const cross = await asRole(
      "authenticated",
      owner.id,
      (tx) =>
        tx`update profiles set playmat_id = 'playmat-order' where id = ${other.id} returning id`,
    );
    expect(cross).toHaveLength(0);

    // Invalid enum is rejected by the check constraint.
    await expect(
      updateCosmetics(db, owner.id, {
        playmat: "https://evil.example/mat.svg" as never,
        cardback: "cardback-fury",
      }),
    ).rejects.toThrow();

    // Premium itself still cannot be self-granted.
    await expect(
      asRole(
        "authenticated",
        other.id,
        (tx) => tx`update profiles set premium = true where id = ${other.id}`,
      ),
    ).rejects.toThrow();
  });

  it("keeps guests away from profiles", async () => {
    await expect(
      asRole("anon", null, (tx) => tx`select playmat_id from profiles`),
    ).rejects.toThrow();
  });
});

describe("deck_card_arts (#1019)", () => {
  it("stores, reads, updates and cascades alt art with the deck", async () => {
    const owner = (await createAuthUser()).id;
    const deck = await createDeck(
      db,
      { name: "Art deck", list: legalList, isLegal: true, cardArts: ALT_ART },
      owner,
    );
    expect(await getDeck(db, deck.id, owner)).toMatchObject({ cardArts: ALT_ART });
    const listed = await listSavedDecks(db, owner);
    expect(listed.find((item) => item.id === deck.id)?.cardArts).toEqual(ALT_ART);

    const updated = await updateDeck(
      db,
      deck.id,
      { name: "Art deck", list: legalList, isLegal: true, cardArts: {} },
      owner,
    );
    expect(updated?.cardArts).toEqual({});
    expect(await getDeck(db, deck.id, owner)).toMatchObject({ cardArts: {} });

    const withArt = await updateDeck(
      db,
      deck.id,
      { name: "Art deck", list: legalList, isLegal: true, cardArts: { Incinerate: "ogn-003-024" } },
      owner,
    );
    expect(withArt?.cardArts).toEqual({ Incinerate: "ogn-003-024" });

    expect(await deleteDeck(db, deck.id, owner)).toBe(true);
    const leftover =
      await sql`select count(*)::int as n from deck_card_arts where deck_id = ${deck.id}`;
    expect(leftover[0]!.n).toBe(0);
  });

  it("enforces owner RLS on deck_card_arts and allows guest reads only", async () => {
    const ownerA = (await createAuthUser()).id;
    const ownerB = (await createAuthUser()).id;
    const owned = await createDeck(
      db,
      { name: "RLS art owned", list: legalList, isLegal: true, cardArts: ALT_ART },
      ownerA,
    );
    const guest = await createDeck(db, {
      name: "RLS art guest",
      list: legalList,
      isLegal: true,
      cardArts: ALT_ART,
    });

    const ownRows = await asRole(
      "authenticated",
      ownerA,
      (tx) => tx`select print_id from deck_card_arts where deck_id = ${owned.id}`,
    );
    expect(ownRows).toHaveLength(1);
    const foreignRows = await asRole(
      "authenticated",
      ownerB,
      (tx) => tx`select print_id from deck_card_arts where deck_id = ${owned.id}`,
    );
    expect(foreignRows).toHaveLength(0);
    const guestRows = await asRole(
      "anon",
      null,
      (tx) => tx`select print_id from deck_card_arts where deck_id = ${guest.id}`,
    );
    expect(guestRows).toHaveLength(1);
    await expect(
      asRole(
        "anon",
        null,
        (tx) =>
          tx`insert into deck_card_arts (deck_id, card_name, print_id) values (${guest.id}, 'Incinerate', 'x')`,
      ),
    ).rejects.toThrow();
    await expect(
      asRole(
        "authenticated",
        ownerB,
        (tx) =>
          tx`insert into deck_card_arts (deck_id, card_name, print_id) values (${owned.id}, 'Incinerate', 'x')`,
      ),
    ).rejects.toThrow();
  });
});
