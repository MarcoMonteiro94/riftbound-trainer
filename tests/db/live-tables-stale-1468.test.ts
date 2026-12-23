/**
 * #1468: "Live now" só mostra mesa com jogada (updated_at) nos últimos 10 min.
 */
import { randomUUID } from "node:crypto";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIVE_TABLE_STALE_MS, listLiveTableRows } from "@/lib/db/persona-matches";
import { onlineMatches, onlineRooms } from "@/lib/db/schema";
import { duelConfig } from "@/lib/sim/client/fixtures/decks";
import type { DeckList } from "@/lib/sim/cards/deck-list";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
const NOW = Date.UTC(2032, 4, 10, 12, 0, 0);
const PERSONA_A = "kuroz7";
const PERSONA_B = "flickerfox";

const DECK_LIST: DeckList = {
  legend: "Kennen - Heart of the Tempest",
  champion: "Kennen - Keeper of Balance",
  mainDeck: [{ name: "Gust", count: 40 }],
  runes: [{ name: "Chaos Rune", count: 12 }],
  battlefields: ["Zaun Warrens", "Minefield", "Ruined Monastery"],
};

let testDb: TestDatabase;
let db: NodePgDatabase;

beforeAll(async () => {
  testDb = await createTestDatabase("rb_live_tables_1468", { url });
  db = testDb.db;
});

afterAll(async () => {
  await testDb?.drop();
});

async function insertTable(input: {
  readonly code: string;
  readonly updatedAt: number;
  readonly createdAt?: number;
}): Promise<void> {
  const roomId = randomUUID();
  const matchId = randomUUID();
  await db.insert(onlineRooms).values({
    id: roomId,
    code: input.code,
    hostSeat: "p1",
    seats: {
      p1: { name: "kuroz7", tokenHash: "h1", personaId: PERSONA_A },
      p2: { name: "flickerfox", tokenHash: "h2", personaId: PERSONA_B },
    },
    currentMatchId: matchId,
    expiresAt: new Date(NOW + 3_600_000),
  });
  await db.insert(onlineMatches).values({
    id: matchId,
    roomId,
    config: duelConfig(7),
    deckLists: { p1: DECK_LIST, p2: DECK_LIST },
    defsHash: "defs",
    intents: [],
    seq: 0,
    status: "playing",
    createdAt: new Date(input.createdAt ?? NOW - 3_600_000),
    updatedAt: new Date(input.updatedAt),
  });
}

describe("#1468 live tables stale window", () => {
  it("keeps active and freshly created tables and drops one stalled for 11 min", async () => {
    expect(LIVE_TABLE_STALE_MS).toBe(10 * 60_000);
    await insertTable({ code: "STALE11M", updatedAt: NOW - 11 * 60_000 });
    await insertTable({ code: "ACTIVE02M", updatedAt: NOW - 2 * 60_000 });
    await insertTable({ code: "FRESHNEW", updatedAt: NOW, createdAt: NOW });

    const rows = await listLiveTableRows(db, NOW);
    expect(rows.map((row) => row.code)).toEqual(["ACTIVE02M", "FRESHNEW"]);
  });
});
