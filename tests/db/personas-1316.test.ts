import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type postgres from "postgres";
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
import { matchHistory, rankedMatches, rankedProfiles } from "@/lib/db/schema";
import { getUserMatchDetail, getUserStats, listUserMatches } from "@/lib/db/user-stats";
import type { DeckMeta } from "@/lib/sim/online/decks";
import type { MatchHistoryDetailsInput } from "@/lib/sim/online";
import type { MatchHistoryInput } from "@/lib/sim/online/history";
import { parseGlobalStatsQueryParams } from "@/lib/stats/global";
import { PERSONAS } from "@/server/online/personas/catalog";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const SEASON = "2032-04";
const NOW = Date.UTC(2032, 3, 20, 12, 0, 0);
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const M_PERSONA_WIN = "10000000-0000-4000-8000-000000000001";
const M_PERSONA_VS_PERSONA = "10000000-0000-4000-8000-000000000002";
const M_RANKED_PERSONA = "10000000-0000-4000-8000-000000000003";
const M_HUMAN = "10000000-0000-4000-8000-000000000004";

const ANNIE: DeckMeta = {
  source: "starter",
  deckId: null,
  name: "Annie - Dark Child",
  legend: "Annie - Dark Child",
  champion: "Annie - Fiery",
};
const KENNEN: DeckMeta = {
  source: "custom",
  deckId: null,
  name: "Kennen deck",
  legend: "Kennen - Heart of the Tempest",
  champion: "Kennen - Keeper of Balance",
};
const SETT: DeckMeta = {
  source: "custom",
  deckId: null,
  name: "Sett deck",
  legend: "Sett - The Boss",
  champion: "Sett - Kingpin",
};
const GAREN: DeckMeta = {
  source: "starter",
  deckId: null,
  name: "Garen - Might of Demacia",
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
};

let testDb: TestDatabase;
let sql: postgres.Sql;
let db: NodePgDatabase;
let kuroz7RankedId = "";

function at(minute: number): number {
  return Date.UTC(2032, 3, 10, 12, minute, 0);
}

function historyInput(overrides: Partial<MatchHistoryInput> = {}): MatchHistoryInput {
  return {
    matchId: randomUUID(),
    roomId: randomUUID(),
    rematchOf: null,
    mode: "casual",
    season: SEASON,
    startedAt: at(0),
    finishedAt: at(1),
    durationMs: 60_000,
    endReason: "victory",
    winnerSeat: "p1",
    p1AccountId: A,
    p2AccountId: B,
    p1PersonaId: null,
    p2PersonaId: null,
    winnerAccountId: A,
    p1Deck: ANNIE,
    p2Deck: GAREN,
    ...overrides,
  };
}

function detailsFor(matchId: string): MatchHistoryDetailsInput {
  return {
    matchId,
    firstPlayer: "p1",
    turns: 7,
    p1Score: 3,
    p2Score: 6,
    p1Battlefield: "Zaun Warrens",
    p2Battlefield: "Minefield",
    p1OpeningHand: ["Gust", "Rebuke"],
    p2OpeningHand: ["Daring Poro"],
    p1MulliganReturned: ["Rebuke"],
    p2MulliganReturned: [],
    p1HandKept: ["Gust", "Rebuke"],
    p2HandKept: ["Daring Poro"],
    p1DeckCards: [{ section: "main", cardName: "Gust", copies: 2 }],
    p2DeckCards: [{ section: "main", cardName: "Daring Poro", copies: 2 }],
  };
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

function query(params: string) {
  const parsed = parseGlobalStatsQueryParams(new URLSearchParams(params), NOW);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

beforeAll(async () => {
  testDb = await createTestDatabase("rb_personas_1316", { url });
  sql = testDb.sql;
  db = testDb.db;

  const [persona] = await sql<{ ranked_id: string }[]>`
    select ranked_id from personas where id = 'kuroz7'`;
  kuroz7RankedId = persona!.ranked_id;

  await sql`
    insert into auth.users (id, email, raw_user_meta_data) values
      (${A}, 'alice@test.local', '{"display_name":"Alice"}'::jsonb),
      (${B}, 'bob@test.local', '{"display_name":"Bob"}'::jsonb)`;

  await recordMatchHistory(
    db,
    historyInput({
      matchId: M_PERSONA_WIN,
      finishedAt: at(10),
      startedAt: at(9),
      winnerSeat: "p2",
      p1AccountId: A,
      p2AccountId: null,
      p1PersonaId: null,
      p2PersonaId: "kuroz7",
      winnerAccountId: null,
      p1Deck: ANNIE,
      p2Deck: KENNEN,
    }),
  );
  await recordMatchHistoryDetails(db, detailsFor(M_PERSONA_WIN));

  await recordMatchHistory(
    db,
    historyInput({
      matchId: M_PERSONA_VS_PERSONA,
      finishedAt: at(20),
      startedAt: at(19),
      winnerSeat: "p1",
      p1AccountId: null,
      p2AccountId: null,
      p1PersonaId: "kuroz7",
      p2PersonaId: "flickerfox",
      winnerAccountId: null,
      p1Deck: KENNEN,
      p2Deck: SETT,
    }),
  );

  await recordMatchHistory(
    db,
    historyInput({
      matchId: M_RANKED_PERSONA,
      mode: "ranked",
      finishedAt: at(30),
      startedAt: at(29),
      winnerSeat: "p1",
      p1AccountId: A,
      p2AccountId: null,
      p1PersonaId: null,
      p2PersonaId: "kuroz7",
      winnerAccountId: A,
      p1Deck: ANNIE,
      p2Deck: KENNEN,
    }),
  );

  await recordMatchHistory(
    db,
    historyInput({
      matchId: M_HUMAN,
      finishedAt: at(40),
      startedAt: at(39),
      winnerSeat: "p1",
      p1AccountId: A,
      p2AccountId: B,
      winnerAccountId: A,
      p1Deck: ANNIE,
      p2Deck: GAREN,
    }),
  );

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
      accountId: kuroz7RankedId,
      season: SEASON,
      rating: 1484,
      peakRating: 1500,
      games: 1,
      wins: 0,
      losses: 1,
    },
  ]);
  await db.insert(rankedMatches).values({
    matchId: M_RANKED_PERSONA,
    season: SEASON,
    accountP1: A,
    accountP2: kuroz7RankedId,
    winnerSeat: "p1",
    winnerAccountId: A,
    reason: "victory",
    p1RatingBefore: 1500,
    p1RatingAfter: 1516,
    p2RatingBefore: 1500,
    p2RatingAfter: 1484,
    createdAt: new Date(at(30)),
  });
});

afterAll(async () => {
  await testDb?.drop();
});

describe("personas schema and migration #1316", () => {
  it("creates personas with the fixed catalog ids, a nick each, RLS and no Auth accounts", async () => {
    const rows = await sql<{ id: string; nick: string; ranked_id: string }[]>`
      select id, nick, ranked_id from personas order by id`;
    expect(rows).toHaveLength(PERSONAS.length);
    expect(rows.map((row) => row.id).sort()).toEqual(PERSONAS.map((persona) => persona.id).sort());
    expect(new Set(rows.map((row) => row.nick.trim().toLowerCase()).filter(Boolean)).size).toBe(24);
    expect(new Set(rows.map((row) => row.ranked_id)).size).toBe(PERSONAS.length);
    const authCount = await sql<{ count: number }[]>`
      select count(*)::int as count from auth.users where id in (
        select ranked_id from personas
      )`;
    expect(authCount).toEqual([{ count: 0 }]);

    const rls = await sql<{ relrowsecurity: boolean }[]>`
      select c.relrowsecurity
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'personas'`;
    expect(rls).toEqual([{ relrowsecurity: true }]);
    await expect(asRole("anon", null, (tx) => tx`select count(*) from personas`)).rejects.toThrow();
    await expect(
      asRole("authenticated", A, (tx) => tx`select count(*) from personas`),
    ).rejects.toThrow();
    await expect(
      asRole("service_role", null, (tx) => tx`select count(*)::int as count from personas`),
    ).resolves.toEqual([{ count: PERSONAS.length }]);
  });

  it("stores the internal persona mark and allows a persona winner without an account", async () => {
    const personaWin = await getMatchHistory(db, M_PERSONA_WIN);
    expect(personaWin).toMatchObject({
      matchId: M_PERSONA_WIN,
      p1AccountId: A,
      p2AccountId: null,
      p1PersonaId: null,
      p2PersonaId: "kuroz7",
      winnerSeat: "p2",
      winnerAccountId: null,
    });
    const both = await getMatchHistory(db, M_PERSONA_VS_PERSONA);
    expect(both).toMatchObject({
      p1AccountId: null,
      p2AccountId: null,
      p1PersonaId: "kuroz7",
      p2PersonaId: "flickerfox",
      winnerAccountId: null,
    });
    const human = await getMatchHistory(db, M_HUMAN);
    expect(human).toMatchObject({ p1PersonaId: null, p2PersonaId: null });
  });

  it("rejects a seat with both account and persona and the same persona on both seats", async () => {
    const raw = (overrides: Partial<typeof matchHistory.$inferInsert> = {}) => ({
      matchId: randomUUID(),
      roomId: randomUUID(),
      rematchOf: null,
      mode: "casual",
      season: SEASON,
      startedAt: new Date(at(0)),
      finishedAt: new Date(at(1)),
      durationMs: 60_000,
      endReason: "victory",
      winnerSeat: "p1",
      p1AccountId: A,
      p2AccountId: B,
      winnerAccountId: A,
      p1DeckSource: "starter",
      p1DeckId: null,
      p1DeckName: "Annie",
      p1Legend: "Annie",
      p1Champion: "Annie",
      p2DeckSource: "starter",
      p2DeckId: null,
      p2DeckName: "Garen",
      p2Legend: "Garen",
      p2Champion: "Garen",
      ...overrides,
    });
    await expect(db.insert(matchHistory).values(raw({ p1PersonaId: "kuroz7" }))).rejects.toThrow();
    await expect(
      db.insert(matchHistory).values(
        raw({
          p1AccountId: null,
          p2AccountId: null,
          p1PersonaId: "kuroz7",
          p2PersonaId: "kuroz7",
          winnerAccountId: null,
        }),
      ),
    ).rejects.toThrow();
    await expect(
      db.insert(matchHistory).values(
        raw({
          p2AccountId: null,
          p2PersonaId: "kuroz7",
          winnerSeat: "p2",
          winnerAccountId: "flickerfox",
        }),
      ),
    ).rejects.toThrow();
  });

  it("keeps the rollback SQL documented as a comment in the migration", () => {
    const migration = readFileSync(path.join(MIGRATIONS, "0016_personas_1316.sql"), "utf8");
    expect(migration).toContain("-- Reversão");
    expect(migration).toContain('-- DROP TABLE IF EXISTS "personas"');
  });
});

describe("history, profile, stats and leaderboard with personas #1316", () => {
  it("lists persona matches by account and keeps the internal mark out of public lists", async () => {
    const forA = await listMatchHistory(db, { accountId: A, season: SEASON });
    expect(forA.map((row) => row.matchId)).toEqual([M_HUMAN, M_RANKED_PERSONA, M_PERSONA_WIN]);
    expect(await getMatchHistorySummary(db, { accountId: A, season: SEASON })).toEqual({
      games: 3,
      byMode: { casual: 2, ranked: 1 },
      account: {
        accountId: A,
        games: 3,
        wins: 2,
        losses: 1,
        byMode: {
          casual: { games: 2, wins: 1, losses: 1 },
          ranked: { games: 1, wins: 1, losses: 0 },
        },
      },
    });
    expect(await getMatchHistoryDetails(db, M_PERSONA_WIN)).toMatchObject({
      matchId: M_PERSONA_WIN,
      turns: 7,
      p2Score: 6,
    });
  });

  it("shows the persona nick and Legends in the player profile API without persona markers", async () => {
    const stats = await getUserStats(db, {
      accountId: A,
      mode: "all",
      season: SEASON,
      currentSeason: SEASON,
    });
    expect(stats.totals).toMatchObject({ games: 3, wins: 2, losses: 1 });
    expect(stats.legends).toEqual([
      expect.objectContaining({ legend: ANNIE.legend, games: 3, wins: 2, losses: 1 }),
    ]);
    expect(stats.points).toEqual([
      expect.objectContaining({
        id: M_RANKED_PERSONA,
        result: "win",
        yourLegend: ANNIE.legend,
        opponentLegend: KENNEN.legend,
        opponentName: "kuroz7",
      }),
    ]);

    const page = await listUserMatches(db, {
      accountId: A,
      mode: "all",
      range: { period: "all", season: null, startMs: null, endMs: null },
      season: null,
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(page.items).toHaveLength(3);
    const personaMatch = page.items.find((item) => item.matchId === M_PERSONA_WIN)!;
    expect(personaMatch.opponent).toEqual({
      displayName: "kuroz7",
      legend: KENNEN.legend,
    });
    expect(personaMatch.opponentDeck).toEqual({
      legend: KENNEN.legend,
      champion: KENNEN.champion,
    });
    expect(Object.keys(personaMatch).sort()).not.toContain("p1PersonaId");
    expect(JSON.stringify(page)).not.toMatch(/persona/i);
    expect(JSON.stringify(page)).not.toContain(kuroz7RankedId);

    const detail = await getUserMatchDetail(db, {
      accountId: A,
      matchId: M_PERSONA_WIN,
    });
    expect(detail?.opponent).toEqual({
      displayName: "kuroz7",
      legend: KENNEN.legend,
    });
    expect(detail?.details).toMatchObject({
      firstPlayer: "you",
      battlefields: { you: "Zaun Warrens", opponent: "Minefield" },
    });
    expect(JSON.stringify(detail)).not.toMatch(/persona/i);
    expect(JSON.stringify(stats)).not.toMatch(/persona/i);
    expect(JSON.stringify(stats)).not.toContain(kuroz7RankedId);
  });

  it("counts persona matches in Stats by default and separates people only for admins", async () => {
    const all = await getGlobalStats(db, query(`period=season&season=${SEASON}&mode=all`));
    expect(all.totals).toMatchObject({ matches: 4, activePlayers: 4 });
    expect(all.byMode).toEqual({
      casual: { matches: 3, activePlayers: 4 },
      ranked: { matches: 1, activePlayers: 2 },
    });
    expect(all.legends).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ legend: KENNEN.legend, games: 3, wins: 2 }),
      ]),
    );
    expect(JSON.stringify(all)).not.toMatch(/persona/i);
    expect(JSON.stringify(all)).not.toContain(kuroz7RankedId);

    const people = await getGlobalStats(db, query(`period=season&season=${SEASON}&mode=all`), {
      peopleOnly: true,
    });
    expect(people.totals).toMatchObject({ matches: 1, activePlayers: 2 });
    expect(people.byMode).toEqual({
      casual: { matches: 1, activePlayers: 2 },
      ranked: { matches: 0, activePlayers: 0 },
    });
    expect(people.legends.map((row) => row.legend)).not.toContain(KENNEN.legend);

    const meta = await getMetaOverview(db, query(`period=season&season=${SEASON}&mode=all`));
    expect(meta).toMatchObject({ matches: 4, players: 4 });
    expect(meta.legends.find((row) => row.legend === KENNEN.legend)).toMatchObject({
      games: 3,
      wins: 2,
    });
    expect(JSON.stringify(meta)).not.toMatch(/persona/i);

    const metaPeople = await getMetaOverview(
      db,
      query(`period=season&season=${SEASON}&mode=all`),
      NOW,
      { peopleOnly: true },
    );
    expect(metaPeople).toMatchObject({ matches: 1, players: 2 });
    expect(metaPeople.legends.map((row) => row.legend)).not.toContain(KENNEN.legend);

    const detail = await getMetaLegendDetail(
      db,
      query(`period=season&season=${SEASON}&mode=all`),
      KENNEN.legend,
      NOW,
    );
    expect(detail).toMatchObject({ legend: KENNEN.legend, lists: 1 });
    expect(detail.cards).toContainEqual(expect.objectContaining({ card: "Daring Poro", lists: 1 }));
    const detailPeople = await getMetaLegendDetail(
      db,
      query(`period=season&season=${SEASON}&mode=all`),
      KENNEN.legend,
      NOW,
      { peopleOnly: true },
    );
    expect(detailPeople).toMatchObject({ legend: KENNEN.legend, lists: 0 });
    expect(detailPeople.cards).toEqual([]);
  });

  it("reads persona names in the leaderboard and filters them out in peopleOnly", async () => {
    const board = await getRankedLeaderboard(db, {
      season: SEASON,
      currentSeason: SEASON,
      limit: 50,
      viewerAccountId: A,
    });
    expect(board.entries.map((entry) => entry.displayName)).toEqual(["Alice", "kuroz7"]);
    expect(board.entries[0]).toMatchObject({
      displayName: "Alice",
      legend: ANNIE.legend,
      lastMatchAt: new Date(at(30)).toISOString(),
    });
    expect(board.entries[1]).toMatchObject({
      displayName: "kuroz7",
      legend: KENNEN.legend,
      lastMatchAt: new Date(at(30)).toISOString(),
    });
    expect(board.me).toEqual(board.entries[0]);
    const serialized = JSON.stringify(board);
    expect(serialized).not.toMatch(/persona/i);
    expect(serialized).not.toContain(kuroz7RankedId);

    const people = await getRankedLeaderboard(db, {
      season: SEASON,
      currentSeason: SEASON,
      limit: 50,
      viewerAccountId: A,
      peopleOnly: true,
    });
    expect(people.entries).toHaveLength(1);
    expect(people.entries[0]).toMatchObject({
      displayName: "Alice",
      legend: null,
      lastMatchAt: null,
    });
    expect(JSON.stringify(people)).not.toMatch(/persona/i);
  });
});
