import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set: `pnpm test:db` needs a Postgres (see .env.example)");
}

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
const migratorRole = `rb_mig_${suffix}`;
const createdDatabases: string[] = [];
const connections: postgres.Sql[] = [];
let admin: postgres.Sql;

function withDatabase(base: string, name: string): string {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
}

async function createMigratorDatabase(prefix: string): Promise<postgres.Sql> {
  const name = `${prefix}_${suffix}`;
  await admin.unsafe(`create database ${name} owner ${migratorRole}`);
  createdDatabases.push(name);
  const sql = postgres(withDatabase(url!, name), { max: 1, onnotice: () => {} });
  connections.push(sql);
  return sql;
}

async function migrationFiles(): Promise<{ prior: string[]; accounts: string }> {
  const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql")).sort();
  const accounts = files.find((f) => f.startsWith("0005_"));
  if (!accounts) throw new Error("0005 migration not found");
  return { prior: files.filter((f) => f < accounts), accounts };
}

async function applyMigrationFile(sql: postgres.Sql, file: string): Promise<void> {
  const text = await readFile(path.join(MIGRATIONS, file), "utf8");
  const statements = text
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter((s) => s !== "");
  for (const statement of statements) {
    await sql.unsafe(statement);
  }
}

async function applyPriorAsMigrator(sql: postgres.Sql, prior: string[]): Promise<string> {
  const { accounts } = await migrationFiles();
  await sql.unsafe(`set role ${migratorRole}`);
  for (const file of prior) await applyMigrationFile(sql, file);
  return accounts;
}

beforeAll(async () => {
  admin = postgres(url!, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create role ${migratorRole} login nosuperuser nocreatedb createrole`);
  await admin.unsafe(`
    do $$
    begin
      begin
        create role anon nologin noinherit;
      exception when duplicate_object then null;
      end;
      begin
        create role authenticated nologin noinherit;
      exception when duplicate_object then null;
      end;
      begin
        create role service_role nologin noinherit bypassrls;
      exception when duplicate_object then null;
      end;
    end
    $$;
  `);
});

afterAll(async () => {
  for (const sql of connections) await sql?.end();
  for (const name of createdDatabases) {
    await admin?.unsafe(`drop database if exists ${name} with (force)`);
  }
  await admin?.unsafe(`drop role if exists ${migratorRole}`);
  await admin?.end();
});

describe("0005 accounts auth stub", () => {
  it("creates the auth stub on a clean Postgres and the signup trigger works", async () => {
    const sql = await createMigratorDatabase("rb_auth_clean");
    const { prior } = await migrationFiles();
    const accounts = await applyPriorAsMigrator(sql, prior);
    await applyMigrationFile(sql, accounts);

    const id = randomUUID();
    await sql`
      insert into auth.users (id, email, raw_user_meta_data)
      values (${id}, 'clean@riftbound.gg', ${JSON.stringify({ display_name: "Clean" })}::text::jsonb)
    `;
    const rows = await sql`select display_name from profiles where id = ${id}`;
    expect(rows).toEqual([{ display_name: "Clean" }]);
    const fn = await sql`
      select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'auth' and p.proname = 'uid'
    `;
    expect(fn).toHaveLength(1);
  });

  it("skips creating schema/table/function when auth already exists without CREATE privilege", async () => {
    const sql = await createMigratorDatabase("rb_auth_supa");
    await sql.unsafe("create schema auth");
    await sql.unsafe(`
      create table auth.users (
        id uuid primary key not null,
        email text,
        raw_user_meta_data jsonb default '{}'::jsonb not null
      )
    `);
    await sql.unsafe(`
      create function auth.uid() returns uuid language sql stable as $$
        select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
      $$
    `);
    await sql.unsafe("revoke all on schema auth from public");
    await sql.unsafe(`grant usage on schema auth to ${migratorRole} with grant option`);
    // The migration role owns the table (so it can manage the signup trigger) but has no
    // CREATE on the auth schema, like Supabase's managed auth schema.
    await sql.unsafe(`alter table auth.users owner to ${migratorRole}`);
    const existingId = randomUUID();
    await sql`
      insert into auth.users (id, email, raw_user_meta_data)
      values (${existingId}, 'existing@riftbound.gg', '{}'::text::jsonb)
    `;

    const { prior } = await migrationFiles();
    const accounts = await applyPriorAsMigrator(sql, prior);
    await applyMigrationFile(sql, accounts);

    const existing = await sql`select id from auth.users where id = ${existingId}`;
    expect(existing).toEqual([{ id: existingId }]);
    const newId = randomUUID();
    await sql`
      insert into auth.users (id, email, raw_user_meta_data)
      values (${newId}, 'after@riftbound.gg', ${JSON.stringify({ display_name: "After" })}::text::jsonb)
    `;
    const rows = await sql`select display_name from profiles where id = ${newId}`;
    expect(rows).toEqual([{ display_name: "After" }]);
  });
});
