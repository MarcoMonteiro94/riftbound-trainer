import { randomUUID } from "node:crypto";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordMatchHistory } from "@/lib/db/history";
import { resetMatches } from "@/lib/db/reset-matches";
import { matchHistory, matchHistoryDeckCards } from "@/lib/db/schema";
import type { DeckMeta } from "@/lib/sim/online/decks";
import type { MatchHistoryInput } from "@/lib/sim/online/history";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
const SEASON = "2033-01";
const T = Date.UTC(2033, 0, 10, 12, 0, 0);
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const DECK: DeckMeta = {
  source: "starter",
  deckId: null,
  name: "Annie - Dark Child",
  legend: "Annie - Dark Child",
  champion: "Annie - Fiery",
};

let testDb: TestDatabase;
let db: NodePgDatabase;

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

beforeAll(async () => {
  testDb = await createTestDatabase("rb_personas_reset_1316", { url });
  db = testDb.db;
});

afterAll(async () => {
  await testDb?.drop();
});

describe("reset matches script #1316", () => {
  it("deletes only persona matches for personas mode, and everything for all", async () => {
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

    const onlyPersonas = await resetMatches(db, "personas");
    expect(onlyPersonas).toEqual({
      mode: "personas",
      matchHistoryDeleted: 2,
      rankedMatchesDeleted: 0,
    });
    const left = await db.select({ matchId: matchHistory.matchId }).from(matchHistory);
    expect(left).toEqual([{ matchId: human.matchId }]);
    expect(
      await db.select({ matchId: matchHistoryDeckCards.matchId }).from(matchHistoryDeckCards),
    ).toEqual([]);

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
      rankedMatchesDeleted: 0,
    });
    expect(await db.select({ matchId: matchHistory.matchId }).from(matchHistory)).toEqual([]);
  });
});
