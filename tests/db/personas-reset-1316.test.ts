import { randomUUID } from "node:crypto";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordMatchHistory } from "@/lib/db/history";
import { getRankedLeaderboard } from "@/lib/db/leaderboard";
import { resetMatches } from "@/lib/db/reset-matches";
import {
  matchHistory,
  matchHistoryDeckCards,
  rankedMatches,
  rankedProfiles,
} from "@/lib/db/schema";
import type { DeckMeta } from "@/lib/sim/online/decks";
import type { MatchHistoryInput } from "@/lib/sim/online/history";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
const SEASON = "2033-01";
const T = Date.UTC(2033, 0, 10, 12, 0, 0);
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const DECK_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const DECK: DeckMeta = {
  source: "starter",
  deckId: null,
  name: "Annie - Dark Child",
  legend: "Annie - Dark Child",
  champion: "Annie - Fiery",
};

let testDb: TestDatabase;
let db: NodePgDatabase;
let kuroz7RankedId = "";
let flickerfoxRankedId = "";

function input(overrides: Partial<MatchHistoryInput> = {}): MatchHistoryInput {
  return {
    matchId: randomUUID(),
    roomId: randomUUID(),
    rematchOf: null,
    mode: "casual",
    season: SEASON,
    startedAt: T,
    finishedAt: T + 60_000,
    durationMs: 60_000,
    endReason: "victory",
    winnerSeat: "p1",
    p1AccountId: A,
    p2AccountId: B,
    p1PersonaId: null,
    p2PersonaId: null,
    winnerAccountId: A,
    p1Deck: DECK,
    p2Deck: DECK,
    ...overrides,
  };
}

function rankedMatch(
  matchId: string,
  accountP1: string,
  accountP2: string,
  winnerAccountId: string,
  winnerSeat: "p1" | "p2" = "p1",
) {
  return {
    matchId,
    season: SEASON,
    accountP1,
    accountP2,
    winnerSeat,
    winnerAccountId,
    reason: "victory" as const,
    p1RatingBefore: 1500,
    p1RatingAfter: 1516,
    p2RatingBefore: 1500,
    p2RatingAfter: 1484,
    createdAt: new Date(T),
  };
}

beforeAll(async () => {
  testDb = await createTestDatabase("rb_personas_reset_1316", { url });
  db = testDb.db;
  const personaRows = await testDb.sql<{ id: string; ranked_id: string }[]>`
    select id, ranked_id from personas where id in ('kuroz7', 'flickerfox')`;
  kuroz7RankedId = personaRows.find((row) => row.id === "kuroz7")!.ranked_id;
  flickerfoxRankedId = personaRows.find((row) => row.id === "flickerfox")!.ranked_id;
  await testDb.sql`
    insert into auth.users (id, email, raw_user_meta_data) values
      (${A}, 'alice@test.local', '{"display_name":"Alice"}'::jsonb),
      (${B}, 'bob@test.local', '{"display_name":"Bob"}'::jsonb)`;
  await testDb.sql`
    insert into decks (id, owner_id, name, legend, champion, format, is_legal)
    values (${DECK_ID}, ${A}, 'Reset deck', 'Annie', 'Annie', 'standard', true)`;
});

afterAll(async () => {
  await testDb?.drop();
});

describe("reset matches script #1316", () => {
  it("resets persona matches and leaderboard rows, then everything, leaving accounts/profiles/decks/personas intact", async () => {
    const human = input();
    const personaVsHuman = input({
      p1AccountId: B,
      p2AccountId: null,
      p2PersonaId: "kuroz7",
      winnerSeat: "p2",
      winnerAccountId: null,
    });
    const personaVsPersona = input({
      p1AccountId: null,
      p2AccountId: null,
      p1PersonaId: "kuroz7",
      p2PersonaId: "flickerfox",
      winnerAccountId: null,
    });
    for (const row of [human, personaVsHuman, personaVsPersona]) {
      await recordMatchHistory(db, row);
    }
    await db.insert(matchHistoryDeckCards).values({
      matchId: personaVsHuman.matchId,
      seat: "p2",
      section: "main",
      cardName: "Daring Poro",
      copies: 2,
    });

    await db.insert(rankedProfiles).values([
      {
        accountId: A,
        season: SEASON,
        rating: 1510,
        peakRating: 1540,
        games: 2,
        wins: 1,
        losses: 1,
      },
      {
        accountId: B,
        season: SEASON,
        rating: 1480,
        peakRating: 1500,
        games: 2,
        wins: 1,
        losses: 1,
      },
      {
        accountId: kuroz7RankedId,
        season: SEASON,
        rating: 1600,
        peakRating: 1600,
        games: 2,
        wins: 2,
        losses: 0,
      },
      {
        accountId: flickerfoxRankedId,
        season: SEASON,
        rating: 1450,
        peakRating: 1480,
        games: 1,
        wins: 0,
        losses: 1,
      },
    ]);
    const linkedPersonaMatch = personaVsHuman.matchId;
    const personaSideMatch = randomUUID();
    const personaVsPersonaMatch = randomUUID();
    const humanOnlyMatch = randomUUID();
    await db
      .insert(rankedMatches)
      .values([
        rankedMatch(linkedPersonaMatch, A, B, A),
        rankedMatch(personaSideMatch, A, kuroz7RankedId, A),
        rankedMatch(personaVsPersonaMatch, kuroz7RankedId, flickerfoxRankedId, kuroz7RankedId),
        rankedMatch(humanOnlyMatch, A, B, B, "p2"),
      ]);

    const before = await getRankedLeaderboard(db, {
      season: SEASON,
      currentSeason: SEASON,
      limit: 50,
      viewerAccountId: null,
    });
    expect(before.entries.map((entry) => entry.displayName)).toEqual([
      "kuroz7",
      "Alice",
      "Bob",
      "flickerfox",
    ]);

    const onlyPersonas = await resetMatches(db, "personas");
    expect(onlyPersonas).toEqual({
      mode: "personas",
      matchHistoryDeleted: 2,
      rankedMatchesDeleted: 3,
      rankedProfilesDeleted: 2,
    });
    expect(await db.select({ matchId: matchHistory.matchId }).from(matchHistory)).toEqual([
      { matchId: human.matchId },
    ]);
    expect(
      await db.select({ matchId: matchHistoryDeckCards.matchId }).from(matchHistoryDeckCards),
    ).toEqual([]);
    const leftRanked = await db.select({ matchId: rankedMatches.matchId }).from(rankedMatches);
    expect(leftRanked).toEqual([{ matchId: humanOnlyMatch }]);
    const leftProfiles = await db
      .select({ accountId: rankedProfiles.accountId })
      .from(rankedProfiles);
    expect(new Set(leftProfiles.map((row) => row.accountId))).toEqual(new Set([A, B]));

    const boardAfterPersonas = await getRankedLeaderboard(db, {
      season: SEASON,
      currentSeason: SEASON,
      limit: 50,
      viewerAccountId: A,
    });
    expect(boardAfterPersonas.entries.map((entry) => entry.displayName)).toEqual(["Alice", "Bob"]);
    expect(JSON.stringify(boardAfterPersonas)).not.toContain(kuroz7RankedId);
    expect(JSON.stringify(boardAfterPersonas)).not.toContain(flickerfoxRankedId);

    const nextHuman = input();
    const nextPersona = input({
      p1AccountId: null,
      p2AccountId: B,
      p1PersonaId: "kuroz7",
      winnerSeat: "p2",
      winnerAccountId: B,
    });
    await recordMatchHistory(db, nextHuman);
    await recordMatchHistory(db, nextPersona);

    const all = await resetMatches(db, "all");
    expect(all).toEqual({
      mode: "all",
      matchHistoryDeleted: 3,
      rankedMatchesDeleted: 1,
      rankedProfilesDeleted: 2,
    });
    expect(await db.select({ matchId: matchHistory.matchId }).from(matchHistory)).toEqual([]);
    expect(await db.select({ matchId: rankedMatches.matchId }).from(rankedMatches)).toEqual([]);
    expect(await db.select({ accountId: rankedProfiles.accountId }).from(rankedProfiles)).toEqual(
      [],
    );
    const emptyBoard = await getRankedLeaderboard(db, {
      season: SEASON,
      currentSeason: SEASON,
      limit: 50,
      viewerAccountId: A,
    });
    expect(emptyBoard.entries).toEqual([]);
    expect(emptyBoard.players).toBe(0);

    const counts = await testDb.sql<
      { users: number; profiles: number; decks: number; personas: number }[]
    >`
      select
        (select count(*)::int from auth.users where id in (${A}, ${B})) as users,
        (select count(*)::int from profiles where id in (${A}, ${B})) as profiles,
        (select count(*)::int from decks where id = ${DECK_ID}) as decks,
        (select count(*)::int from personas) as personas`;
    expect(counts).toEqual([{ users: 2, profiles: 2, decks: 1, personas: 24 }]);
  });
});
