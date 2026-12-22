import { randomUUID } from "node:crypto";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { recordMatchHistory, recordMatchHistoryDetails } from "@/lib/db/history";
import { rankedMatches, rankedProfiles } from "@/lib/db/schema";
import type { DeckMeta } from "@/lib/sim/online/decks";
import type { MatchHistoryDetailsInput, MatchHistoryInput } from "@/lib/sim/online";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

let testDb: TestDatabase | null = null;
const sessionUser: {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
} = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  email: "admin@test.local",
  displayName: "Alice",
  createdAt: "2026-01-01T00:00:00.000Z",
};

vi.mock("@/lib/auth/server", () => ({ getSessionUser: async () => sessionUser }));
vi.mock("@/lib/db", () => ({
  getDb: () => {
    if (testDb === null) throw new Error("test db is not ready");
    return testDb.db;
  },
}));

const { GET: getMeStats } = await import("@/app/api/me/stats/route");
const { GET: getMeMatches } = await import("@/app/api/me/matches/route");
const { GET: getMeMatchDetail } = await import("@/app/api/me/matches/[id]/route");
const { GET: getLeaderboard } = await import("@/app/api/leaderboard/route");
const { GET: getGlobalStats } = await import("@/app/api/stats/global/route");
const { GET: getMetaOverview } = await import("@/app/api/stats/meta/route");
const { GET: getMetaLegend } = await import("@/app/api/stats/meta/legend/route");

const url = requireDatabaseUrl();
const SEASON = "2032-04";
const NOW = Date.UTC(2032, 3, 20, 12, 0, 0);
const A = sessionUser.id;
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PERSONA_MATCH = "30000000-0000-4000-8000-000000000001";
const HUMAN_MATCH = "30000000-0000-4000-8000-000000000002";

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
const KENNEN: DeckMeta = {
  source: "custom",
  deckId: null,
  name: "Kennen deck",
  legend: "Kennen - Heart of the Tempest",
  champion: "Kennen - Keeper of Balance",
};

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

function request(path: string): Request {
  return new Request(`http://localhost${path}`);
}

beforeAll(async () => {
  testDb = await createTestDatabase("rb_personas_api_1316", { url });
  db = testDb.db;
  const [persona] = await testDb.sql<{ ranked_id: string }[]>`
    select ranked_id from personas where id = 'kuroz7'`;
  kuroz7RankedId = persona!.ranked_id;

  await testDb.sql`
    insert into auth.users (id, email, raw_user_meta_data) values
      (${A}, ${sessionUser.email}, '{"display_name":"Alice"}'::jsonb),
      (${B}, 'bob@test.local', '{"display_name":"Bob"}'::jsonb)`;

  await recordMatchHistory(
    db,
    historyInput({
      matchId: PERSONA_MATCH,
      mode: "ranked",
      finishedAt: at(20),
      startedAt: at(19),
      p1AccountId: A,
      p2AccountId: null,
      p2PersonaId: "kuroz7",
      winnerAccountId: A,
      p1Deck: ANNIE,
      p2Deck: KENNEN,
    }),
  );
  const details: MatchHistoryDetailsInput = {
    matchId: PERSONA_MATCH,
    firstPlayer: "p1",
    turns: 4,
    p1Score: 8,
    p2Score: 3,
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
  await recordMatchHistory(
    db,
    historyInput({
      matchId: HUMAN_MATCH,
      finishedAt: at(30),
      startedAt: at(29),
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
    matchId: PERSONA_MATCH,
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
    createdAt: new Date(at(20)),
  });
});

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  sessionUser.email = "admin@test.local";
  process.env.ADMIN_EMAILS = "admin@test.local";
});

afterAll(async () => {
  vi.restoreAllMocks();
  delete process.env.ADMIN_EMAILS;
  await testDb?.drop();
});

function assertNoPersonaMarker(value: unknown): void {
  const text = JSON.stringify(value);
  expect(text).not.toMatch(/persona/i);
  expect(text).not.toContain(kuroz7RankedId);
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const entry of node) visit(entry);
      return;
    }
    if (typeof node === "object" && node !== null) {
      for (const key of Object.keys(node)) {
        expect(key, `key ${key}`).not.toMatch(/persona/i);
        visit((node as Record<string, unknown>)[key]);
      }
    }
  };
  visit(value);
}

describe("public APIs never reveal persona identity #1316", () => {
  it("me/stats, me/matches, me/matches/[id], leaderboard and stats return no persona marker", async () => {
    const responses = await Promise.all([
      getMeStats(request(`/api/me/stats?season=${SEASON}&mode=all`)),
      getMeMatches(request(`/api/me/matches?season=${SEASON}&mode=all`)),
      getMeMatchDetail(request(`/api/me/matches/${PERSONA_MATCH}`), {
        params: Promise.resolve({ id: PERSONA_MATCH }),
      }),
      getLeaderboard(request(`/api/leaderboard?season=${SEASON}`)),
      getGlobalStats(request(`/api/stats/global?period=season&season=${SEASON}&mode=all`)),
      getMetaOverview(request(`/api/stats/meta?period=season&season=${SEASON}&mode=all`)),
      getMetaLegend(
        request(
          `/api/stats/meta/legend?period=season&season=${SEASON}&mode=all&legend=${encodeURIComponent("Annie - Dark Child")}`,
        ),
      ),
    ]);
    const bodies = [];
    for (const response of responses) {
      expect(response.status).toBe(200);
      const body = await response.json();
      assertNoPersonaMarker(body);
      bodies.push(body);
    }
    // The persona's public nick is shown normally in the player's own profile and board.
    const matchesBody = bodies[1] as { items: { opponent: { displayName: string } | null }[] };
    expect(matchesBody.items.some((item) => item.opponent?.displayName === "kuroz7")).toBe(true);
    const boardBody = bodies[3] as { entries: { displayName: string }[] };
    expect(boardBody.entries.map((entry) => entry.displayName)).toContain("kuroz7");
    const stats = bodies[0] as { totals: { games: number } };
    expect(stats.totals.games).toBe(2);
  });

  it("applies peopleOnly only for admins, leaving the public response identical", async () => {
    const admin = await getGlobalStats(
      request(`/api/stats/global?period=season&season=${SEASON}&mode=all&peopleOnly=1`),
    );
    expect(admin.status).toBe(200);
    expect(((await admin.json()) as { totals: { matches: number } }).totals.matches).toBe(1);

    const adminBoard = await getLeaderboard(
      request(`/api/leaderboard?season=${SEASON}&peopleOnly=1`),
    );
    expect(adminBoard.status).toBe(200);
    const adminBoardBody = (await adminBoard.json()) as {
      entries: { displayName: string; legend: string | null }[];
    };
    expect(adminBoardBody.entries.map((entry) => entry.displayName)).toEqual(["Alice"]);
    expect(adminBoardBody.entries[0]?.legend).toBeNull();

    sessionUser.email = "player@test.local";
    process.env.ADMIN_EMAILS = "admin@test.local";
    const nonAdmin = await getGlobalStats(
      request(`/api/stats/global?period=season&season=${SEASON}&mode=all&peopleOnly=1`),
    );
    expect(nonAdmin.status).toBe(200);
    expect(((await nonAdmin.json()) as { totals: { matches: number } }).totals.matches).toBe(2);

    const nonAdminBoard = await getLeaderboard(
      request(`/api/leaderboard?season=${SEASON}&peopleOnly=1`),
    );
    expect(nonAdminBoard.status).toBe(200);
    const nonAdminBoardBody = (await nonAdminBoard.json()) as {
      entries: { displayName: string }[];
    };
    expect(nonAdminBoardBody.entries.map((entry) => entry.displayName)).toEqual([
      "Alice",
      "kuroz7",
    ]);
  });
});
