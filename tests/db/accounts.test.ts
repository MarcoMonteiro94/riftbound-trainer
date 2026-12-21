import { randomUUID } from "node:crypto";
import path from "node:path";
import { eq } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDeck, deleteDeck, getDeck, listSavedDecks, updateDeck } from "@/lib/db/decks";
import { getProfile, setPremium, updateDisplayName } from "@/lib/db/profiles";
import { decks } from "@/lib/db/schema";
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

const starter = STARTER_DECKS[0]!;
const legalList: DeckList = {
  legend: starter.legend,
  champion: starter.champion,
  mainDeck: starter.mainDeck.map(({ name, count }) => ({ name, count })),
  runes: starter.runes.map(({ name, count }) => ({ name, count })),
  battlefields: [...starter.battlefields],
};

async function createAuthUser(metadata: Record<string, unknown> = {}, email?: string) {
  const id = randomUUID();
  const address = email ?? `${id.slice(0, 8)}@riftbound.gg`;
  await sql`insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${address}, ${JSON.stringify(metadata)}::text::jsonb)`;
  return { id, email: address };
}

/** Runs `fn` as the PostgREST role with a verified JWT subject (RLS enforced). */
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

const deckInput = (name: string) => ({ name, list: legalList, isLegal: true });

describe("profiles schema, trigger and premium protection", () => {
  it("creates a profile on signup from metadata or the email local part", async () => {
    const withMeta = await createAuthUser({ display_name: "Marco" });
    const fromEmail = await createAuthUser({}, "nasus@riftbound.gg");
    const a = await getProfile(db, withMeta.id);
    const b = await getProfile(db, fromEmail.id);
    expect(a).toMatchObject({ id: withMeta.id, displayName: "Marco", premium: false });
    expect(b).toMatchObject({ id: fromEmail.id, displayName: "nasus", premium: false });
  });

  it("creates a free profile for Google OAuth metadata using full_name/name (#1024)", async () => {
    const google = await createAuthUser({
      full_name: "Google Player",
      name: "Google Player",
      avatar_url: "https://lh3.googleusercontent.com/a/example",
      email_verified: true,
    });
    expect(await getProfile(db, google.id)).toMatchObject({
      id: google.id,
      displayName: "Google Player",
      premium: false,
    });

    const fullOnly = await createAuthUser({ full_name: "Full Name Only" });
    expect((await getProfile(db, fullOnly.id))?.displayName).toBe("Full Name Only");
  });

  it("deletes the profile when the auth user is deleted (cascade)", async () => {
    const user = await createAuthUser();
    expect(await getProfile(db, user.id)).not.toBeNull();
    await sql`delete from auth.users where id = ${user.id}`;
    expect(await getProfile(db, user.id)).toBeNull();
  });

  it("lets the owner read and update display_name but never premium", async () => {
    const owner = await createAuthUser({ display_name: "Owner" });
    const other = await createAuthUser({ display_name: "Other" });

    const own = await asRole(
      "authenticated",
      owner.id,
      (tx) => tx`select id, display_name, premium from profiles where id = ${owner.id}`,
    );
    expect(own).toHaveLength(1);
    expect(own[0]!.premium).toBe(false);

    const hidden = await asRole(
      "authenticated",
      owner.id,
      (tx) => tx`select id from profiles where id = ${other.id}`,
    );
    expect(hidden).toHaveLength(0);

    await asRole(
      "authenticated",
      owner.id,
      (tx) => tx`update profiles set display_name = 'Renamed' where id = ${owner.id}`,
    );
    expect((await getProfile(db, owner.id))?.displayName).toBe("Renamed");

    await expect(
      asRole(
        "authenticated",
        owner.id,
        (tx) => tx`update profiles set premium = true where id = ${owner.id}`,
      ),
    ).rejects.toThrow();
    expect((await getProfile(db, owner.id))?.premium).toBe(false);

    const otherUpdate = await asRole(
      "authenticated",
      owner.id,
      (tx) => tx`update profiles set display_name = 'Hacked' where id = ${other.id} returning id`,
    );
    expect(otherUpdate).toHaveLength(0);

    await expect(
      asRole(
        "authenticated",
        owner.id,
        (tx) =>
          tx`insert into profiles (id, display_name, premium) values (${randomUUID()}, 'Fake', true)`,
      ),
    ).rejects.toThrow();
  });

  it("lets only the service role/admin grant premium", async () => {
    const user = await createAuthUser();
    expect((await getProfile(db, user.id))?.premium).toBe(false);

    await asRole(
      "service_role",
      null,
      (tx) => tx`update profiles set premium = true where id = ${user.id}`,
    );
    expect((await getProfile(db, user.id))?.premium).toBe(true);

    // Direct DB admin path (default DATABASE_URL) also works.
    expect((await setPremium(db, user.id, false))?.premium).toBe(false);
    expect((await updateDisplayName(db, user.id, "Nasus"))?.displayName).toBe("Nasus");
  });

  it("does not expose profiles to anonymous requests", async () => {
    await expect(asRole("anon", null, (tx) => tx`select * from profiles`)).rejects.toThrow();
  });
});

describe("deck ownership repository", () => {
  it("scopes guest/global and per-owner decks on list, get, update and delete", async () => {
    const ownerA = (await createAuthUser()).id;
    const ownerB = (await createAuthUser()).id;

    const global = await createDeck(db, deckInput("Global deck"));
    const a = await createDeck(db, deckInput("A deck"), ownerA);
    const b = await createDeck(db, deckInput("B deck"), ownerB);

    expect((await listSavedDecks(db)).map((d) => d.id)).toEqual([global.id]);
    expect((await listSavedDecks(db, ownerA)).map((d) => d.id)).toEqual([a.id]);
    expect((await listSavedDecks(db, ownerB)).map((d) => d.id)).toEqual([b.id]);

    expect(await getDeck(db, a.id, ownerB)).toBeNull();
    expect(await getDeck(db, a.id, null)).toBeNull();
    expect(await updateDeck(db, a.id, deckInput("Stolen"), ownerB)).toBeNull();
    expect(await deleteDeck(db, a.id, ownerB)).toBe(false);
    expect((await getDeck(db, a.id, ownerA))?.name).toBe("A deck");

    expect((await updateDeck(db, a.id, deckInput("A renamed"), ownerA))?.name).toBe("A renamed");
    expect(await deleteDeck(db, a.id, ownerA)).toBe(true);
    expect(await getDeck(db, a.id, ownerA)).toBeNull();
  });
});

describe("RLS on decks and deck_cards", () => {
  it("shows authenticated users only their own decks and blocks cross-owner writes", async () => {
    const ownerA = (await createAuthUser()).id;
    const ownerB = (await createAuthUser()).id;

    const global = await createDeck(db, deckInput("RLS global"));
    const a = await createDeck(db, deckInput("RLS A"), ownerA);
    const b = await createDeck(db, deckInput("RLS B"), ownerB);

    const visibleA = await asRole(
      "authenticated",
      ownerA,
      (tx) => tx`select id from decks order by name`,
    );
    expect(visibleA.map((r) => r.id)).toEqual([a.id]);

    const inserted = await asRole(
      "authenticated",
      ownerA,
      (tx) =>
        tx`insert into decks (owner_id, name, legend, champion) values (${ownerA}, 'Own new', 'L', 'C') returning id`,
    );
    expect(inserted).toHaveLength(1);

    await expect(
      asRole(
        "authenticated",
        ownerA,
        (tx) =>
          tx`insert into decks (owner_id, name, legend, champion) values (${ownerB}, 'Spoof', 'L', 'C')`,
      ),
    ).rejects.toThrow();

    const touchedB = await asRole(
      "authenticated",
      ownerA,
      (tx) => tx`update decks set name = 'Hacked' where id = ${b.id} returning id`,
    );
    expect(touchedB).toHaveLength(0);
    const deletedB = await asRole(
      "authenticated",
      ownerA,
      (tx) => tx`delete from decks where id = ${b.id} returning id`,
    );
    expect(deletedB).toHaveLength(0);
    expect((await getDeck(db, b.id, ownerB))?.name).toBe("RLS B");
    expect((await getDeck(db, global.id, null))?.name).toBe("RLS global");

    const cardsA = await asRole(
      "authenticated",
      ownerA,
      (tx) => tx`select deck_id from deck_cards`,
    );
    expect(cardsA.every((r) => r.deck_id === a.id || r.deck_id === inserted[0]!.id)).toBe(true);
    await expect(
      asRole(
        "authenticated",
        ownerA,
        (tx) =>
          tx`insert into deck_cards (deck_id, card_name, slot, count) values (${b.id}, 'Sneaky', 'main', 1)`,
      ),
    ).rejects.toThrow();
  });

  it("lets anonymous/guest reads see only global decks and never write", async () => {
    const global = await createDeck(db, deckInput("Guest visible"));
    const owner = (await createAuthUser()).id;
    const owned = await createDeck(db, deckInput("Private deck"), owner);

    const visible = await asRole("anon", null, (tx) => tx`select id from decks`);
    const ids = visible.map((r) => r.id);
    expect(ids).toContain(global.id);
    expect(ids).not.toContain(owned.id);

    const visibleIds = new Set(ids);
    const cards = await asRole("anon", null, (tx) => tx`select deck_id from deck_cards`);
    expect(cards.every((r) => visibleIds.has(r.deck_id))).toBe(true);
    expect(cards.some((r) => r.deck_id === global.id)).toBe(true);

    await expect(
      asRole(
        "anon",
        null,
        (tx) => tx`insert into decks (name, legend, champion) values ('Guest write', 'L', 'C')`,
      ),
    ).rejects.toThrow();
    await expect(
      asRole(
        "anon",
        null,
        (tx) => tx`update decks set name = 'Guest hacked' where id = ${global.id} returning id`,
      ),
    ).rejects.toThrow();
    expect((await getDeck(db, global.id, null))?.name).toBe("Guest visible");
  });

  it("keeps decks.owner_id nullable for guest/global rows", async () => {
    const global = await createDeck(db, deckInput("Guest row"));
    const rows = await db.select().from(decks).where(eq(decks.id, global.id));
    expect(rows[0]?.ownerId).toBeNull();
  });
});
