/**
 * #1318 no Postgres: a tabela de versões (migration 0017, só servidor), as
 * contas sobre o histórico e o comportamento antes da migration.
 */
import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordMatchHistory } from "@/lib/db/history";
import type { DeckMeta } from "@/lib/sim/online/decks";
import type { MatchHistoryInput } from "@/lib/sim/online/history";
import { findPersona, catalogVersion, nextVersion } from "@/server/online/personas";
import { PostgresOnlineStore } from "@/server/online/postgres-store";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const SEASON = "2032-12";
const persona = findPersona("TempoBlade")!;

const meta = (legend: string): DeckMeta => ({
  source: "custom",
  deckId: null,
  name: "d",
  legend,
  champion: "c",
});

let testDb: TestDatabase;
let oldDb: TestDatabase;
let oldMigrations = "";

async function record(
  db: TestDatabase["db"],
  input: {
    readonly minute: number;
    readonly p1: string;
    readonly p2: string;
    readonly winner: "p1" | "p2";
    readonly p1Legend: string;
    readonly p2Legend: string;
    readonly season?: string;
  },
): Promise<void> {
  const finishedAt = Date.UTC(2032, 11, 10, 12, input.minute, 0);
  const row: MatchHistoryInput = {
    matchId: randomUUID(),
    roomId: randomUUID(),
    rematchOf: null,
    mode: "casual",
    season: input.season ?? SEASON,
    startedAt: finishedAt - 30_000,
    finishedAt,
    durationMs: 30_000,
    endReason: "victory",
    winnerSeat: input.winner,
    p1AccountId: null,
    p2AccountId: null,
    p1PersonaId: input.p1,
    p2PersonaId: input.p2,
    winnerAccountId: null,
    p1Deck: meta(input.p1Legend),
    p2Deck: meta(input.p2Legend),
    createdAt: finishedAt,
  };
  await recordMatchHistory(db, row);
}

beforeAll(async () => {
  testDb = await createTestDatabase("rb_persona_versions", { url });
  oldMigrations = mkdtempSync(path.join(tmpdir(), "rb-migrations-1318-"));
  cpSync(MIGRATIONS, oldMigrations, { recursive: true });
  const journalPath = path.join(oldMigrations, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: { idx: number; tag: string }[];
  };
  // Banco parado antes da 0017: as migrations seguintes também não rodaram.
  const skipped = journal.entries.filter((entry) => entry.idx >= 17);
  journal.entries = journal.entries.filter((entry) => entry.idx < 17);
  writeFileSync(journalPath, JSON.stringify(journal));
  for (const entry of skipped) rmSync(path.join(oldMigrations, `${entry.tag}.sql`));
  oldDb = await createTestDatabase("rb_persona_versions_old", {
    url,
    migrationsFolder: oldMigrations,
  });
});

afterAll(async () => {
  await testDb?.drop();
  await oldDb?.drop();
  if (oldMigrations !== "") rmSync(oldMigrations, { recursive: true, force: true });
});

describe("#1318 persona_versions", () => {
  it("grava, lê em ordem e recusa o mesmo número duas vezes", async () => {
    const store = new PostgresOnlineStore({ db: testDb.db });
    expect(await store.listPersonaVersions(persona.id)).toEqual([]);
    const at = Date.UTC(2032, 11, 1, 10, 0, 0);
    const one = nextVersion(persona, catalogVersion(persona), { reason: "learning: a" }, at);
    expect(await store.appendPersonaVersion(one)).toBe(true);
    expect(await store.appendPersonaVersion({ ...one, reason: "other" })).toBe(false);
    const two = { ...one, version: 2, previousVersion: 1, reason: "deck change: b" };
    expect(await store.appendPersonaVersion(two)).toBe(true);
    expect(await store.listPersonaVersions(persona.id)).toEqual([one, two]);
  });

  it("fica só para o servidor: RLS ligada, sem policies e sem grants públicos", async () => {
    const [table] = await testDb.sql<{ rls: boolean }[]>`
      select relrowsecurity as rls from pg_class where relname = 'persona_versions'`;
    expect(table?.rls).toBe(true);
    const policies = await testDb.sql`
      select 1 from pg_policies where tablename = 'persona_versions'`;
    expect(policies).toHaveLength(0);
    const grants = await testDb.sql<{ grantee: string }[]>`
      select grantee from information_schema.role_table_grants
      where table_name = 'persona_versions' and grantee in ('anon', 'authenticated')`;
    expect(grants).toHaveLength(0);
  });

  it("conta a prática e o que está ganhando, sem espelhos nem outra temporada", async () => {
    const store = new PostgresOnlineStore({ db: testDb.db });
    const A = "Azir - Emperor of the Sands";
    const S = "Sett - The Boss";
    const base = { p1: persona.id, p2: "kuroz7", p1Legend: A, p2Legend: S } as const;
    await record(testDb.db, { ...base, minute: 1, winner: "p1" });
    await record(testDb.db, { ...base, minute: 2, winner: "p2" });
    await record(testDb.db, {
      minute: 3,
      p1: "kuroz7",
      p2: persona.id,
      p1Legend: A,
      p2Legend: A,
      winner: "p2",
    });
    await record(testDb.db, { ...base, minute: 4, winner: "p1", season: "2032-11" });

    const recent = await store.personaRecentMatches(persona.id, 3);
    expect(recent.map((row) => [row.legend, row.won])).toEqual([
      [A, true],
      [A, true],
      [A, false],
    ]);
    expect(recent[0]!.finishedAt).toBe(Date.UTC(2032, 11, 10, 12, 4, 0));
    expect(await store.legendResults(SEASON)).toEqual([
      { legend: A, games: 2, wins: 1 },
      { legend: S, games: 2, wins: 1 },
    ]);
  });

  it("lê o deck atual das personas de uma vez e corta as vitórias pela data (#1479)", async () => {
    const store = new PostgresOnlineStore({ db: testDb.db });
    // Depois das duas versões gravadas acima: vale a mais nova.
    expect(await store.latestPersonaDecks()).toEqual({ [persona.id]: persona.tournamentDeckId });
    const cut = Date.UTC(2032, 11, 10, 12, 2, 0);
    expect((await store.legendResults(SEASON, cut)).map((row) => row.games)).toEqual([1, 1]);
  });

  it("sem a migration 0017 não há versões nem gravação, e o resto segue", async () => {
    const store = new PostgresOnlineStore({ db: oldDb.db });
    expect(await store.listPersonaVersions(persona.id)).toBeNull();
    expect(await store.latestPersonaDecks()).toBeNull();
    const one = nextVersion(persona, catalogVersion(persona), { reason: "learning: a" }, 0);
    expect(await store.appendPersonaVersion(one)).toBe(false);
    expect(await store.personaRecentMatches(persona.id, 10)).toEqual([]);
    expect(await store.legendResults(SEASON)).toEqual([]);
    expect(await store.personaSchemaReady()).toBe(true);
  });
});
