import { randomUUID } from "node:crypto";
import path from "node:path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getGlobalStats } from "@/lib/db/global-stats";
import { recordMatchHistory } from "@/lib/db/history";
import type { MatchHistoryInput } from "@/lib/sim/online/history";
import { assertStatsTestDatabase } from "../support/stats-database";
import type { DeckMeta } from "@/lib/sim/online/decks";
import { parseGlobalStatsQueryParams } from "@/lib/stats/global";

const url = assertStatsTestDatabase(process.env.DATABASE_URL).url;

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const dbName = `rb_global_stats_sample_${randomUUID().replaceAll("-", "")}`;

function withDatabase(base: string, name: string): string {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
}

let admin: postgres.Sql;
let sql: postgres.Sql;
let db: NodePgDatabase;
let pool: Pool;

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const STARTER: DeckMeta = {
  source: "starter",
  deckId: null,
  name: "Annie Starter",
  legend: "Annie",
  champion: "Garen",
};
const RIVAL: DeckMeta = {
  source: "custom",
  deckId: null,
  name: "Rival",
  legend: "Garen",
  champion: "Annie",
};

beforeAll(async () => {
  admin = postgres(url, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${dbName}`);
  sql = postgres(withDatabase(url, dbName), { max: 1, onnotice: () => {} });
  pool = new Pool({ connectionString: withDatabase(url, dbName), max: 1 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: MIGRATIONS });

  const finishedAt = Date.UTC(2024, 4, 10, 12, 0, 0);
  for (let index = 0; index < 20; index += 1) {
    const winnerSeat = index < 12 ? "p1" : "p2";
    const input: MatchHistoryInput = {
      matchId: randomUUID(),
      roomId: randomUUID(),
      rematchOf: null,
      mode: "ranked",
      season: "2024-05",
      startedAt: finishedAt - 60_000,
      finishedAt,
      durationMs: 60_000,
      endReason: "victory",
      winnerSeat,
      p1AccountId: A,
      p2AccountId: B,
      winnerAccountId: winnerSeat === "p1" ? A : B,
      p1Deck: STARTER,
      p2Deck: RIVAL,
    };
    await recordMatchHistory(db, input);
  }
});

afterAll(async () => {
  await pool?.end();
  await sql?.end();
  await admin?.unsafe(`drop database if exists ${dbName} with (force)`);
  await admin?.end();
});

describe("global stats minimum sample over match_history (#1102)", () => {
  it("shows win rates and clears notices at n >= 20 games", async () => {
    const now = Date.UTC(2026, 11, 20, 12, 0, 0);
    const parsed = parseGlobalStatsQueryParams(
      new URLSearchParams("period=season&season=2024-05&mode=ranked"),
      now,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const payload = await getGlobalStats(db, parsed.value);

    expect(payload.totals).toEqual({
      matches: 20,
      activePlayers: 2,
      games: 40,
      wins: 20,
      losses: 20,
      winRate: 0.5,
      lowSample: false,
      notice: null,
    });
    expect(payload.legends).toEqual([
      {
        legend: "Annie",
        games: 20,
        wins: 12,
        losses: 8,
        winRate: 0.6,
        lowSample: false,
        notice: null,
      },
      {
        legend: "Garen",
        games: 20,
        wins: 8,
        losses: 12,
        winRate: 0.4,
        lowSample: false,
        notice: null,
      },
    ]);
    expect(payload.champions.map((row) => [row.champion, row.winRate])).toEqual([
      ["Garen", 0.6],
      ["Annie", 0.4],
    ]);
    expect(payload.topDecks.map((row) => [row.name, row.games, row.winRate, row.notice])).toEqual([
      ["Annie Starter", 20, 0.6, null],
      ["Rival", 20, 0.4, null],
    ]);
  });
});
