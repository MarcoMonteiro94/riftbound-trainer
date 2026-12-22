import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getGlobalStats } from "@/lib/db/global-stats";
import {
  getMatchHistory,
  getMatchHistoryDetails,
  getMatchHistorySummary,
  listMatchHistory,
  recordMatchHistory,
  recordMatchHistoryDetails,
} from "@/lib/db/history";
import { getRankedLeaderboard } from "@/lib/db/leaderboard";
import { getMetaLegendDetail, getMetaOverview } from "@/lib/db/meta-stats";
import { rankedMatches, rankedProfiles } from "@/lib/db/schema";
import { getUserMatchDetail, getUserStats, listUserMatches } from "@/lib/db/user-stats";
import { PostgresOnlineStore } from "@/server/online/postgres-store";
import type { DeckMeta } from "@/lib/sim/online/decks";
import type { MatchHistoryDetailsInput } from "@/lib/sim/online";
import type { MatchHistoryInput } from "@/lib/sim/online/history";
import { parseGlobalStatsQueryParams } from "@/lib/stats/global";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const SEASON = "2032-12";
const NOW = Date.UTC(2032, 11, 20, 12, 0, 0);
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MATCH_ID = "20000000-0000-4000-8000-000000000001";

const ANNIE: DeckMeta = {
  source: "starter",
  deckId: null,
  name: "Annie - Dark Child",
  legend: "Annie - Dark Child",
  champion: "Annie - Fiery",
};
const GAREN: DeckMeta = {
  source: "starter",
  deckId: null,
  name: "Garen - Might of Demacia",
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
};

let testDb: TestDatabase;
let db: NodePgDatabase;
let oldMigrations = "";

beforeAll(async () => {
  oldMigrations = mkdtempSync(path.join(tmpdir(), "rb-migrations-personas-"));
  cpSync(MIGRATIONS, oldMigrations, { recursive: true });
  const journalPath = path.join(oldMigrations, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: { idx: number; tag: string }[];
  };
  // Banco parado antes da 0016: as migrations seguintes também não rodaram.
  const skipped = journal.entries.filter((entry) => entry.idx >= 16);
  journal.entries = journal.entries.filter((entry) => entry.idx < 16);
  writeFileSync(journalPath, JSON.stringify(journal));
  for (const entry of skipped) rmSync(path.join(oldMigrations, `${entry.tag}.sql`));

  testDb = await createTestDatabase("rb_personas_fallback", {
    url,
    migrationsFolder: oldMigrations,
  });
  db = testDb.db;
  await testDb.sql`
    insert into auth.users (id, email, raw_user_meta_data) values
      (${A}, 'alice@test.local', '{"display_name":"Alice"}'::jsonb),
      (${B}, 'bob@test.local', '{"display_name":"Bob"}'::jsonb)`;
});

afterAll(async () => {
  await testDb?.drop();
  if (oldMigrations !== "") rmSync(oldMigrations, { recursive: true, force: true });
});

function query(params: string) {
  const parsed = parseGlobalStatsQueryParams(new URLSearchParams(params), NOW);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

describe("deploy-before-migration compatibility #1316", () => {
  it("keeps history, profile, stats and leaderboard working without personas table/columns", async () => {
    const finishedAt = Date.UTC(2032, 11, 10, 12, 0, 0);
    const startedAt = finishedAt - 60_000;
    const input: MatchHistoryInput = {
      matchId: MATCH_ID,
      roomId: randomUUID(),
      rematchOf: null,
      mode: "ranked",
      season: SEASON,
      startedAt,
      finishedAt,
      durationMs: 60_000,
      endReason: "victory",
      winnerSeat: "p1",
      p1AccountId: A,
      p2AccountId: B,
      winnerAccountId: A,
      p1Deck: ANNIE,
      p2Deck: GAREN,
      createdAt: finishedAt,
    };
    const recorded = await recordMatchHistory(db, input);
    expect(recorded).toMatchObject({
      matchId: MATCH_ID,
      p1AccountId: A,
      p2AccountId: B,
      p1PersonaId: null,
      p2PersonaId: null,
    });

    const details: MatchHistoryDetailsInput = {
      matchId: MATCH_ID,
      firstPlayer: "p1",
      turns: 5,
      p1Score: 8,
      p2Score: 2,
      p1Battlefield: "Zaun Warrens",
      p2Battlefield: "Minefield",
      p1OpeningHand: ["Gust"],
      p2OpeningHand: ["Daring Poro"],
      p1MulliganReturned: [],
      p2MulliganReturned: [],
      p1HandKept: ["Gust"],
      p2HandKept: ["Daring Poro"],
      p1DeckCards: [{ section: "main", cardName: "Gust", copies: 2 }],
      p2DeckCards: [{ section: "main", cardName: "Daring Poro", copies: 2 }],
    };
    await recordMatchHistoryDetails(db, details);
    expect(await getMatchHistoryDetails(db, MATCH_ID)).toMatchObject({
      matchId: MATCH_ID,
      turns: 5,
    });
    expect(await getMatchHistory(db, MATCH_ID)).toEqual(recorded);
    expect(await listMatchHistory(db, { accountId: A })).toEqual([recorded]);
    expect(await getMatchHistorySummary(db, { accountId: A })).toEqual({
      games: 1,
      byMode: { casual: 0, ranked: 1 },
      account: {
        accountId: A,
        games: 1,
        wins: 1,
        losses: 0,
        byMode: {
          casual: { games: 0, wins: 0, losses: 0 },
          ranked: { games: 1, wins: 1, losses: 0 },
        },
      },
    });

    await db.insert(rankedProfiles).values([
      {
        accountId: A,
        season: SEASON,
        rating: 1516,
        peakRating: 1516,
        games: 1,
        wins: 1,
        losses: 0,
      },
      {
        accountId: B,
        season: SEASON,
        rating: 1484,
        peakRating: 1500,
        games: 1,
        wins: 0,
        losses: 1,
      },
    ]);
    await db.insert(rankedMatches).values({
      matchId: MATCH_ID,
      season: SEASON,
      accountP1: A,
      accountP2: B,
      winnerSeat: "p1",
      winnerAccountId: A,
      reason: "victory",
      p1RatingBefore: 1500,
      p1RatingAfter: 1516,
      p2RatingBefore: 1500,
      p2RatingAfter: 1484,
      createdAt: new Date(finishedAt),
    });

    const stats = await getUserStats(db, {
      accountId: A,
      mode: "all",
      season: SEASON,
      currentSeason: SEASON,
    });
    expect(stats.totals).toMatchObject({ games: 1, wins: 1, losses: 0 });
    expect(stats.points).toEqual([expect.objectContaining({ id: MATCH_ID, opponentName: "Bob" })]);

    const page = await listUserMatches(db, {
      accountId: A,
      mode: "all",
      range: { period: "all", season: null, startMs: null, endMs: null },
      season: null,
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.opponent).toEqual({
      displayName: "Bob",
      legend: GAREN.legend,
    });
    expect(await getUserMatchDetail(db, { accountId: A, matchId: MATCH_ID })).toMatchObject({
      matchId: MATCH_ID,
      opponent: { displayName: "Bob" },
    });

    const global = await getGlobalStats(db, query(`period=season&season=${SEASON}&mode=all`));
    expect(global.totals).toMatchObject({ matches: 1, activePlayers: 2 });
    const globalPeople = await getGlobalStats(
      db,
      query(`period=season&season=${SEASON}&mode=all`),
      { peopleOnly: true },
    );
    expect(globalPeople).toEqual(global);

    const meta = await getMetaOverview(db, query(`period=season&season=${SEASON}&mode=all`), NOW);
    expect(meta).toMatchObject({ matches: 1, players: 2 });
    const detail = await getMetaLegendDetail(
      db,
      query(`period=season&season=${SEASON}&mode=all`),
      ANNIE.legend,
      NOW,
    );
    expect(detail).toMatchObject({ legend: ANNIE.legend, lists: 1 });

    const board = await getRankedLeaderboard(db, {
      season: SEASON,
      currentSeason: SEASON,
      limit: 50,
      viewerAccountId: A,
    });
    expect(board.entries.map((entry) => entry.displayName)).toEqual(["Alice", "Bob"]);
    const boardPeople = await getRankedLeaderboard(db, {
      season: SEASON,
      currentSeason: SEASON,
      limit: 50,
      viewerAccountId: A,
      peopleOnly: true,
    });
    expect(boardPeople).toEqual(board);

    // A duplicate insert follows the legacy read path too.
    const repeat = await recordMatchHistory(db, input);
    expect(repeat).toEqual(recorded);
    // The online store reports the migration missing so #1317 tables stay off.
    expect(await new PostgresOnlineStore({ db }).personaSchemaReady()).toBe(false);

    // No personas table/columns exist in this simulated production schema.
    const columns = await testDb.sql<{ column_name: string }[]>`
      select column_name from information_schema.columns
      where table_name = 'match_history' and column_name like '%persona%'`;
    expect(columns).toEqual([]);
    const tables = await testDb.sql<{ table_name: string }[]>`
      select table_name from information_schema.tables where table_name = 'personas'`;
    expect(tables).toEqual([]);
  });
});
