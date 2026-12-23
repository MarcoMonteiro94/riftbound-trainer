import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
const migration = (name: string) =>
  path.resolve(__dirname, "../../supabase/migrations", `${name}.sql`);

let testDb: TestDatabase;
let sql: postgres.Sql;
const alice = randomUUID();
const bob = randomUUID();

async function statements(name: string): Promise<string[]> {
  return (await readFile(migration(name), "utf8"))
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter((statement) => statement !== "");
}

async function run0023(): Promise<void> {
  for (const statement of await statements("0023_private_feedback_shots_1465")) {
    await sql.unsafe(statement);
  }
}

async function objectsSeenBy(role: "authenticated" | "anon", userId: string | null) {
  return sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${role}`);
    if (userId !== null) {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId })}, true)`;
    }
    return tx<{ name: string }[]>`select name from storage.objects order by name`;
  });
}

beforeAll(async () => {
  testDb = await createTestDatabase("rb_private_shots", { url });
  sql = testDb.sql;
  // Schema storage mínimo (o Postgres local não tem o do Supabase).
  await sql.unsafe(`
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean);
    create table storage.objects (bucket_id text, name text);
    create function storage.foldername(name text) returns text[] language sql immutable as
      $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated;
    grant select on storage.objects to anon, authenticated;
  `);
  // Estado de produção antes da 0023: o bloco de Storage da 0013 (bucket público).
  await sql.unsafe((await statements("0013_feedback")).at(-1)!);
  await sql`insert into storage.objects values
    ('feedback-screenshots', ${`${alice}/1.png`}),
    ('feedback-screenshots', ${`${bob}/2.png`})`;
  await sql.unsafe(`grant all on table online_rooms, online_matches to anon, authenticated`);
  await run0023();
});

afterAll(async () => {
  await testDb?.drop();
});

describe("0023 private feedback screenshots (#1465)", () => {
  it("makes the bucket private", async () => {
    expect(await sql`select public from storage.buckets`).toEqual([{ public: false }]);
  });

  it("lets a signed-in account read only its own folder, and anon nothing", async () => {
    expect(await objectsSeenBy("authenticated", alice)).toEqual([{ name: `${alice}/1.png` }]);
    expect(await objectsSeenBy("authenticated", bob)).toEqual([{ name: `${bob}/2.png` }]);
    expect(await objectsSeenBy("anon", null)).toEqual([]);
  });

  it("leaves anon without any grant on the online tables and authenticated as it was", async () => {
    for (const table of ["online_rooms", "online_matches"]) {
      const grants = await sql<{ grantee: string }[]>`
        select distinct grantee from information_schema.role_table_grants
        where table_schema = 'public' and table_name = ${table}
          and grantee in ('anon', 'authenticated')`;
      expect(grants).toEqual([{ grantee: "authenticated" }]);
    }
  });

  it("can run twice", async () => {
    await run0023();
    expect(await objectsSeenBy("authenticated", alice)).toEqual([{ name: `${alice}/1.png` }]);
  });
});
