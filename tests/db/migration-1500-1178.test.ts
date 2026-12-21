import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set: `pnpm test:db` needs a Postgres (see .env.example)");
}

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const dbName = `rb_migration_1500_${randomUUID().replaceAll("-", "")}`;

function withDatabase(base: string, name: string): string {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
}

let admin: postgres.Sql;
let sql: postgres.Sql;
let db: NodePgDatabase;
let pool: Pool;
let migrationFolder = "";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const MATCH = "33333333-3333-4333-8333-333333333333";
const PAST_MATCH = "44444444-4444-4444-8444-444444444444";

beforeAll(async () => {
  admin = postgres(url, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${dbName}`);
  sql = postgres(withDatabase(url, dbName), { max: 1, onnotice: () => {} });
  pool = new Pool({ connectionString: withDatabase(url, dbName), max: 1 });
  db = drizzle(pool);

  // Aplica só até a 0011 para provar o efeito da 0012 sobre linhas existentes.
  migrationFolder = mkdtempSync(path.join(tmpdir(), "rb-migrations-"));
  cpSync(MIGRATIONS, migrationFolder, { recursive: true });
  const journalPath = path.join(migrationFolder, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: { idx: number; tag: string }[];
  };
  journal.entries = journal.entries.filter((entry) => entry.tag !== "0012_ranked_1500");
  writeFileSync(journalPath, JSON.stringify(journal));
  rmSync(path.join(migrationFolder, "0012_ranked_1500.sql"));
  await migrate(db, { migrationsFolder: migrationFolder });
});

afterAll(async () => {
  await pool?.end();
  await sql?.end();
  if (migrationFolder !== "") rmSync(migrationFolder, { recursive: true, force: true });
  await admin?.unsafe(`drop database if exists ${dbName} with (force)`);
  await admin?.end();
});

describe("migration 0012: Ranked base 1500 (#1178)", () => {
  it("shifts only the current season by +300, sets defaults 1500 and can be reverted", async () => {
    const currentSeason = new Date().toISOString().slice(0, 7);
    const pastSeason = "2020-01";

    await sql`
      insert into auth.users (id, email, raw_user_meta_data) values
        (${A}, 'a@test.local', '{}'::jsonb),
        (${B}, 'b@test.local', '{}'::jsonb)`;
    await sql`
      insert into ranked_profiles (account_id, season, rating, peak_rating, games, wins, losses) values
        (${A}, ${currentSeason}, 1200, 1250, 3, 2, 1),
        (${B}, ${currentSeason}, 900, 900, 3, 0, 3),
        (${A}, ${pastSeason}, 1180, 1210, 5, 3, 2)`;
    await sql`
      insert into ranked_matches (
        match_id, season, account_p1, account_p2, winner_seat, winner_account_id,
        reason, p1_rating_before, p1_rating_after, p2_rating_before, p2_rating_after
      ) values
        (${MATCH}, ${currentSeason}, ${A}, ${B}, 'p1', ${A}, 'victory', 1200, 1216, 1200, 1184),
        (${PAST_MATCH}, ${pastSeason}, ${A}, ${B}, 'p2', ${B}, 'victory', 1180, 1164, 1210, 1226)`;

    const migration = readFileSync(path.join(MIGRATIONS, "0012_ranked_1500.sql"), "utf8");
    // Só os statements executáveis (ignora o bloco de reversão comentado).
    const statements = migration
      .split("--> statement-breakpoint")
      .map((part) =>
        part
          .split("\n")
          .filter((line) => !line.trimStart().startsWith("--"))
          .join("\n")
          .trim(),
      )
      .filter((part) => part !== "");
    for (const statement of statements) await sql.unsafe(statement);

    const profiles = await sql<
      { account_id: string; season: string; rating: number; peak_rating: number }[]
    >`select account_id, season, rating, peak_rating from ranked_profiles order by season, rating`;
    expect(profiles).toEqual([
      { account_id: A, season: pastSeason, rating: 1180, peak_rating: 1210 },
      { account_id: B, season: currentSeason, rating: 1200, peak_rating: 1200 },
      { account_id: A, season: currentSeason, rating: 1500, peak_rating: 1550 },
    ]);

    const matches = await sql<
      {
        match_id: string;
        p1_rating_before: number;
        p1_rating_after: number;
        p2_rating_before: number;
        p2_rating_after: number;
      }[]
    >`select match_id, p1_rating_before, p1_rating_after, p2_rating_before, p2_rating_after
      from ranked_matches order by match_id`;
    expect(matches).toEqual(
      expect.arrayContaining([
        {
          match_id: MATCH,
          p1_rating_before: 1500,
          p1_rating_after: 1516,
          p2_rating_before: 1500,
          p2_rating_after: 1484,
        },
        {
          match_id: PAST_MATCH,
          p1_rating_before: 1180,
          p1_rating_after: 1164,
          p2_rating_before: 1210,
          p2_rating_after: 1226,
        },
      ]),
    );

    const defaults = await sql<
      { table_name: string; column_name: string; column_default: string }[]
    >`
      select table_name, column_name, column_default
      from information_schema.columns
      where table_name = 'ranked_profiles' and column_name in ('rating', 'peak_rating')
      order by column_name`;
    expect(defaults.map((row) => row.column_default)).toEqual(["1500", "1500"]);

    // Reversão documentada no fim da migração (mesma temporada da aplicação).
    await sql`
      update ranked_profiles
      set rating = rating - 300, peak_rating = peak_rating - 300
      where season = ${currentSeason}`;
    await sql`
      update ranked_matches
      set p1_rating_before = p1_rating_before - 300,
          p1_rating_after = p1_rating_after - 300,
          p2_rating_before = p2_rating_before - 300,
          p2_rating_after = p2_rating_after - 300
      where season = ${currentSeason}`;
    await sql`alter table ranked_profiles alter column rating set default 1200`;
    await sql`alter table ranked_profiles alter column peak_rating set default 1200`;

    const revertedProfiles = await sql<
      { account_id: string; rating: number; peak_rating: number }[]
    >`select account_id, rating, peak_rating from ranked_profiles where season = ${currentSeason} order by account_id`;
    expect(revertedProfiles).toEqual([
      { account_id: A, rating: 1200, peak_rating: 1250 },
      { account_id: B, rating: 900, peak_rating: 900 },
    ]);
    const revertedMatch = await sql<
      {
        p1_rating_before: number;
        p1_rating_after: number;
        p2_rating_before: number;
        p2_rating_after: number;
      }[]
    >`select p1_rating_before, p1_rating_after, p2_rating_before, p2_rating_after
      from ranked_matches where match_id = ${MATCH}`;
    expect(revertedMatch).toEqual([
      {
        p1_rating_before: 1200,
        p1_rating_after: 1216,
        p2_rating_before: 1200,
        p2_rating_after: 1184,
      },
    ]);
  });
});
