/**
 * #1365 no Postgres: a tabela de medições (migration 0019, só servidor) e o
 * comportamento antes da migration.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  hasPersonaMeasurements,
  listPersonaMeasurements,
  savePersonaMeasurements,
  type PersonaMeasurement,
} from "@/lib/db/persona-measurements";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const TAG = "0019_persona_measurements_1365";

const row: PersonaMeasurement = {
  rulerVersion: "r1-a",
  personaId: "kuroz7",
  personaVersion: 0,
  player: "heuristic",
  botLevel: "facil",
  deckId: "kennen-heart-of-the-tempest",
  games: 16,
  wins: 12,
  unfinished: 0,
  ciLow: 0.505,
  ciHigh: 0.898,
  avgTurns: 9.5,
  avgPoints: 7.25,
  avgBotPoints: 4.5,
};

let testDb: TestDatabase;
let oldDb: TestDatabase;
let oldMigrations = "";

beforeAll(async () => {
  testDb = await createTestDatabase("rb_persona_measure", { url });
  oldMigrations = mkdtempSync(path.join(tmpdir(), "rb-migrations-1365-"));
  cpSync(MIGRATIONS, oldMigrations, { recursive: true });
  const journalPath = path.join(oldMigrations, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: { idx: number; tag: string }[];
  };
  const cut = journal.entries.find((entry) => entry.tag === TAG)?.idx ?? journal.entries.length;
  const skipped = journal.entries.filter((entry) => entry.idx >= cut);
  journal.entries = journal.entries.filter((entry) => entry.idx < cut);
  writeFileSync(journalPath, JSON.stringify(journal));
  for (const entry of skipped) rmSync(path.join(oldMigrations, `${entry.tag}.sql`));
  oldDb = await createTestDatabase("rb_persona_measure_old", {
    url,
    migrationsFolder: oldMigrations,
  });
});

afterAll(async () => {
  await testDb?.drop();
  await oldDb?.drop();
  if (oldMigrations !== "") rmSync(oldMigrations, { recursive: true, force: true });
});

describe("#1365 persona_measurements", () => {
  it("grava por versão da régua sem misturar, e a medição menor não apaga a maior", async () => {
    expect(await savePersonaMeasurements(testDb.db, [row])).toBe(true);
    await savePersonaMeasurements(testDb.db, [{ ...row, rulerVersion: "r1-b", wins: 1 }]);
    await savePersonaMeasurements(testDb.db, [{ ...row, games: 8, wins: 1 }]);
    expect(await listPersonaMeasurements(testDb.db, "r1-a")).toEqual([row]);
    await savePersonaMeasurements(testDb.db, [{ ...row, games: 32, wins: 20 }]);
    expect(await listPersonaMeasurements(testDb.db, "r1-a")).toEqual([
      { ...row, games: 32, wins: 20 },
    ]);
  });

  it("fica só para o servidor: RLS ligada, sem policies e sem grants públicos", async () => {
    const [table] = await testDb.sql<{ rls: boolean }[]>`
      select relrowsecurity as rls from pg_class where relname = 'persona_measurements'`;
    expect(table?.rls).toBe(true);
    const policies = await testDb.sql`
      select 1 from pg_policies where tablename = 'persona_measurements'`;
    expect(policies).toHaveLength(0);
    const grants = await testDb.sql`
      select grantee from information_schema.role_table_grants
      where table_name = 'persona_measurements' and grantee in ('anon', 'authenticated')`;
    expect(grants).toHaveLength(0);
  });

  it("sem a migration 0019, nada quebra", async () => {
    expect(await hasPersonaMeasurements(oldDb.db)).toBe(false);
    expect(await savePersonaMeasurements(oldDb.db, [row])).toBe(false);
    expect(await listPersonaMeasurements(oldDb.db, "r1-a")).toBeNull();
  });
});
