/**
 * #1362: a lista do admin lê mesas com persona e as últimas partidas direto do
 * banco; para quem não é admin a rota não devolve nada.
 */
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { recordMatchHistory, recordMatchHistoryDetails } from "@/lib/db/history";
import { onlineMatches, onlineRooms, profiles } from "@/lib/db/schema";
import { liveMatchesSchema } from "@/lib/live-matches";
import type { DeckMeta } from "@/lib/sim/online/decks";
import { playedRow } from "../unit/admin/live-tables-fixture";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const deferred: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (task: () => unknown) => deferred.push(task) }));

const session = { email: "boss@riftbound.gg" };
let testDb: TestDatabase | null = null;

vi.mock("@/lib/auth/server", () => ({ getSessionUser: async () => ({ id: "u", ...session }) }));
vi.mock("@/lib/db", () => ({ getDb: () => testDb!.db }));

const { GET } = await import("@/app/api/admin/personas/route");

const url = requireDatabaseUrl();
const PERSON = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
let db: NodePgDatabase;

const deck = (legend: string): DeckMeta => ({
  source: "custom",
  deckId: null,
  name: legend,
  legend,
  champion: "Champion",
});

async function table(input: {
  code: string;
  seats: Record<string, { name: string; tokenHash: string; personaId?: string }>;
  status?: "playing" | "finished";
}) {
  const { row } = playedRow(7, 60);
  const roomId = randomUUID();
  const matchId = randomUUID();
  await db.insert(onlineRooms).values({
    id: roomId,
    code: input.code,
    hostSeat: "p1",
    seats: input.seats,
    currentMatchId: matchId,
    expiresAt: new Date(Date.now() + 3_600_000),
  });
  await db.insert(onlineMatches).values({
    id: matchId,
    roomId,
    config: row.config,
    deckLists: row.deckLists,
    deckMeta: { p1: deck("Legend A"), p2: deck("Legend B") },
    defsHash: "x",
    intents: row.intents as never,
    seq: row.intents.length,
    status: input.status ?? "playing",
  });
  return roomId;
}

beforeAll(async () => {
  vi.stubEnv("ADMIN_EMAILS", "boss@riftbound.gg");
  testDb = await createTestDatabase("live_1362", { url });
  db = testDb.db as unknown as NodePgDatabase;
  const persona = { name: "kuroz7", tokenHash: "a", personaId: "kuroz7" };
  await table({
    code: "PERSONA1",
    seats: { p1: persona, p2: { name: "Alice", tokenHash: "b" } },
  });
  await table({
    code: "PEOPLE22",
    seats: { p1: { name: "Bob", tokenHash: "c" }, p2: { name: "Carol", tokenHash: "d" } },
  });
  await table({
    code: "OVER3333",
    seats: { p1: persona, p2: { name: "Dan", tokenHash: "e" } },
    status: "finished",
  });

  await db.execute(sql`insert into auth.users (id) values (${PERSON})`);
  await db
    .insert(profiles)
    .values({ id: PERSON, displayName: "Erin" })
    .onConflictDoUpdate({ target: profiles.id, set: { displayName: "Erin" } });
  const matchId = randomUUID();
  const base = {
    roomId: randomUUID(),
    rematchOf: null,
    mode: "ranked" as const,
    season: "2032-04",
    startedAt: Date.UTC(2032, 3, 10, 12, 0),
    finishedAt: Date.UTC(2032, 3, 10, 12, 14),
    durationMs: 14 * 60_000,
    endReason: "concede" as const,
    winnerSeat: "p1" as const,
    p1AccountId: null,
    p2AccountId: PERSON,
    p1PersonaId: "kuroz7",
    p2PersonaId: null,
    winnerAccountId: null,
    p1Deck: deck("Legend A"),
    p2Deck: deck("Legend B"),
  };
  await recordMatchHistory(db, { ...base, matchId });
  await recordMatchHistoryDetails(db, {
    matchId,
    firstPlayer: "p1",
    turns: 9,
    p1Score: 6,
    p2Score: 2,
    p1Battlefield: "Zaun Warrens",
    p2Battlefield: "Minefield",
    p1OpeningHand: null,
    p2OpeningHand: null,
    p1MulliganReturned: null,
    p2MulliganReturned: null,
    p1HandKept: null,
    p2HandKept: null,
    p1DeckCards: [],
    p2DeckCards: [],
  });
  // Partida entre duas pessoas: fora da lista.
  await recordMatchHistory(db, {
    ...base,
    matchId: randomUUID(),
    p1AccountId: randomUUID(),
    p1PersonaId: null,
    winnerAccountId: PERSON,
    winnerSeat: "p2",
  });
});

afterAll(async () => {
  await testDb?.drop();
});

describe("GET /api/admin/personas (#1362)", () => {
  it("lists the live persona tables with score and turn, and the recent matches", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const data = liveMatchesSchema.parse(await response.json());

    expect(data.live.map((row) => row.code)).toEqual(["PERSONA1"]);
    expect(data.live[0]!.players).toEqual({
      p1: { nick: "kuroz7", legend: "Legend A" },
      p2: { nick: "Alice", legend: "Legend B" },
    });
    expect(data.live[0]!.progress).toBe("pending");
    await Promise.all(deferred.map((task) => task()));
    const next = liveMatchesSchema.parse(await (await GET()).json());
    expect(next.live[0]!.progress).toMatchObject({ score: { p1: 2, p2: 3 } });

    expect(data.recent).toHaveLength(1);
    expect(data.recent[0]).toMatchObject({
      mode: "ranked",
      winner: "p1",
      endReason: "concede",
      score: { p1: 6, p2: 2 },
      turns: 9,
      durationMs: 14 * 60_000,
    });
    expect(data.recent[0]!.players.p2.nick).toBe("Erin");
    expect(data.recent[0]!.players.p1.nick.toLowerCase()).toBe("kuroz7");
  });

  it("gives a regular account nothing at all", async () => {
    session.email = "player@riftbound.gg";
    const response = await GET();
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    session.email = "boss@riftbound.gg";
  });
});
