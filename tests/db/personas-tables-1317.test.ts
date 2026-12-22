import { randomUUID } from "node:crypto";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getRankedLeaderboard } from "@/lib/db/leaderboard";
import { getMatchHistory, recordMatchHistory } from "@/lib/db/history";
import type { DeckMeta, MatchHistoryInput, NewMatchRecord } from "@/lib/sim/online";
import { duelConfig } from "@/lib/sim/client/fixtures/decks";
import { PERSONAS, PERSONA_RANKED_IDS } from "@/server/online/personas/catalog";
import { PostgresOnlineStore } from "@/server/online/postgres-store";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
const SEASON = "2032-05";
const NOW = Date.UTC(2032, 4, 10, 12, 0, 0);
const PERSONA_A = "kuroz7";
const PERSONA_B = "flickerfox";

const DECK_LIST = {
  legend: "Kennen - Heart of the Tempest",
  champion: "Kennen - Keeper of Balance",
  mainDeck: [{ name: "Gust", count: 40 }],
  runes: [{ name: "Chaos Rune", count: 12 }],
  battlefields: ["Zaun Warrens", "Minefield", "Ruined Monastery"],
};

const KENNEN: DeckMeta = {
  source: "custom",
  deckId: null,
  name: "kuroz7",
  legend: "Kennen - Heart of the Tempest",
  champion: "Kennen - Keeper of Balance",
};
const SETT: DeckMeta = {
  source: "custom",
  deckId: null,
  name: "flickerfox",
  legend: "Sett - The Boss",
  champion: "Sett - Kingpin",
};

let testDb: TestDatabase;
let sql: postgres.Sql;
let db: NodePgDatabase;
let rankedA = "";
let rankedB = "";

beforeAll(async () => {
  testDb = await createTestDatabase("rb_personas_tables_1317", { url });
  sql = testDb.sql;
  db = testDb.db;
  const rows = await sql<{ id: string; ranked_id: string }[]>`
    select id, ranked_id from personas where id in (${PERSONA_A}, ${PERSONA_B})`;
  rankedA = rows.find((row) => row.id === PERSONA_A)!.ranked_id;
  rankedB = rows.find((row) => row.id === PERSONA_B)!.ranked_id;
});

afterAll(async () => {
  await testDb?.drop();
});

describe("#1317 persona tables and Ranked persistence", () => {
  it("reads persona ranked ids from migration 0016 and agrees with the catalog", () => {
    expect(rankedA).toBe(PERSONA_RANKED_IDS[PERSONA_A]);
    expect(rankedB).toBe(PERSONA_RANKED_IDS[PERSONA_B]);
    expect(PERSONAS.map((persona) => PERSONA_RANKED_IDS[persona.id]).filter(Boolean)).toHaveLength(
      PERSONAS.length,
    );
  });

  it("reports the persona schema ready and lists/resumes playing persona rooms", async () => {
    const store = new PostgresOnlineStore({ db, now: () => NOW });
    expect(await store.personaSchemaReady()).toBe(true);

    const room = await store.createRoom({
      code: `PT${randomUUID().slice(0, 8)}`,
      hostSeat: "p1",
      seats: {
        p1: { name: "kuroz7", tokenHash: "h1", personaId: PERSONA_A },
        p2: { name: "flickerfox", tokenHash: "h2", personaId: PERSONA_B },
      },
      mode: "ranked",
    });
    const matchId = randomUUID();
    const match: NewMatchRecord = {
      id: matchId,
      roomId: room.id,
      rematchOf: null,
      config: duelConfig(7),
      deckLists: { p1: DECK_LIST, p2: DECK_LIST },
      defsHash: "defs",
      createdAt: NOW,
    };
    await store.createMatch(match);
    await store.updateRoom({ ...room, currentMatchId: matchId });

    const playing = await store.listPlayingRooms();
    expect(playing.map((row) => row.code)).toContain(room.code);
    const listed = playing.find((row) => row.code === room.code)!;
    expect(listed.seats.p1?.personaId).toBe(PERSONA_A);
    expect(listed.seats.p2?.personaId).toBe(PERSONA_B);
    expect(listed.mode).toBe("ranked");

    const finished = await store.appendIntent(
      matchId,
      0,
      { type: "concede", seat: "p2" },
      {
        seq: 1,
        status: "finished",
        result: { winner: "p1", reason: "concede" },
        finalHash: "final",
      },
    );
    expect(finished).toBe(true);
    expect((await store.listPlayingRooms()).map((row) => row.code)).not.toContain(room.code);
  });

  it("applies a persona x persona Ranked result once and shows both nicks in the leaderboard", async () => {
    const store = new PostgresOnlineStore({ db, now: () => NOW });
    const matchId = randomUUID();
    const input = {
      matchId,
      accountP1: rankedA,
      accountP2: rankedB,
      winnerSeat: "p1" as const,
      reason: "victory" as const,
      now: NOW,
    };
    const applied = await store.recordRankedMatch(input);
    expect(applied.applied).toBe(true);
    expect(applied.p1).toMatchObject({ accountId: rankedA, rating: 1516, games: 1, wins: 1 });
    expect(applied.p2).toMatchObject({
      accountId: rankedB,
      rating: 1484,
      games: 1,
      losses: 1,
    });
    const duplicate = await store.recordRankedMatch(input);
    expect(duplicate.applied).toBe(false);
    expect(await store.getRankedProfile(rankedA, SEASON)).toMatchObject({ rating: 1516, games: 1 });
    expect(await store.getRankedProfile(rankedB, SEASON)).toMatchObject({ rating: 1484, games: 1 });
    expect(await store.listRankedMatches({ season: SEASON })).toHaveLength(1);

    const history: MatchHistoryInput = {
      matchId,
      roomId: randomUUID(),
      rematchOf: null,
      mode: "ranked",
      season: SEASON,
      startedAt: NOW - 60_000,
      finishedAt: NOW,
      durationMs: 60_000,
      endReason: "victory",
      winnerSeat: "p1",
      p1AccountId: null,
      p2AccountId: null,
      p1PersonaId: PERSONA_A,
      p2PersonaId: PERSONA_B,
      winnerAccountId: null,
      p1Deck: KENNEN,
      p2Deck: SETT,
      createdAt: NOW,
    };
    await recordMatchHistory(db, history);
    expect(await getMatchHistory(db, matchId)).toMatchObject({
      p1PersonaId: PERSONA_A,
      p2PersonaId: PERSONA_B,
      winnerAccountId: null,
    });

    const board = await getRankedLeaderboard(db, {
      season: SEASON,
      currentSeason: SEASON,
      limit: 50,
    });
    expect(board.entries.map((entry) => entry.displayName)).toEqual(["kuroz7", "flickerfox"]);
    expect(board.entries.map((entry) => entry.rating)).toEqual([1516, 1484]);
    const serialized = JSON.stringify(board);
    expect(serialized).not.toContain(rankedA);
    expect(serialized).not.toContain(rankedB);

    const peopleOnly = await getRankedLeaderboard(db, {
      season: SEASON,
      currentSeason: SEASON,
      limit: 50,
      peopleOnly: true,
    });
    expect(peopleOnly.entries).toEqual([]);
  });
});
