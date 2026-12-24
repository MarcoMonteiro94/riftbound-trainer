import { describe, expect, it } from "vitest";
import type { DeckList } from "@/lib/sim/cards";
import type { GameConfigInput, GameEndReason, Intent, Seat } from "@/lib/sim/engine";
import {
  DEFAULT_ROOM_TTL_MS,
  MemoryOnlineStore,
  type MatchProgress,
  type NewMatchRecord,
} from "@/lib/sim/online";
import { duelConfig } from "@/lib/sim/client/fixtures/decks";

const DECK: DeckList = {
  legend: "legend",
  champion: "champion",
  mainDeck: [],
  runes: [],
  battlefields: [],
};

const DECK_LISTS: Readonly<Record<Seat, DeckList>> = { p1: DECK, p2: DECK };

function newMatch(id: string, roomId: string): NewMatchRecord {
  return {
    id,
    roomId,
    rematchOf: null,
    config: duelConfig(7) as GameConfigInput,
    deckLists: DECK_LISTS,
    defsHash: "defs-hash",
    createdAt: 1000,
  };
}

const INTENT: Intent = { type: "mulligan", seat: "p1", cardIds: [] };
const OTHER_INTENT: Intent = { type: "mulligan", seat: "p2", cardIds: [] };

function progress(
  seq: number,
  overrides: Partial<MatchProgress> = {},
): MatchProgress & {
  readonly seq: number;
} {
  return {
    seq,
    status: overrides.status ?? "playing",
    result: overrides.result ?? null,
    finalHash: overrides.finalHash ?? null,
  };
}

describe("MemoryOnlineStore", () => {
  it("creates and finds rooms with deterministic ids, timestamps and TTL", async () => {
    let id = 0;
    const store = new MemoryOnlineStore({
      now: () => 1000,
      newId: () => `id-${++id}`,
      roomTtlMs: 5000,
    });
    const room = await store.createRoom({
      code: "ABCD2345",
      hostSeat: "p1",
      seats: { p1: { name: "Ada", tokenHash: "hash-1" } },
    });
    expect(room).toEqual({
      id: "id-1",
      code: "ABCD2345",
      hostSeat: "p1",
      seats: { p1: { name: "Ada", tokenHash: "hash-1" } },
      practice: false,
      mode: "casual",
      currentMatchId: null,
      rematchVotes: [],
      createdAt: 1000,
      updatedAt: 1000,
      expiresAt: 6000,
    });
    expect(await store.findRoomByCode("ABCD2345")).toEqual(room);
    expect(await store.findRoomByCode("ZZZZ9999")).toBeNull();
    await expect(
      store.createRoom({
        code: "ABCD2345",
        hostSeat: "p2",
        seats: {},
      }),
    ).rejects.toThrow(/already exists/);
    expect(DEFAULT_ROOM_TTL_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("updates rooms and keeps the code index in sync", async () => {
    let now = 1000;
    const store = new MemoryOnlineStore({ now: () => now, newId: () => "room-1", roomTtlMs: 5000 });
    const room = await store.createRoom({ code: "ABCD2345", hostSeat: "p1", seats: {} });
    now = 1500;
    await store.updateRoom({
      ...room,
      currentMatchId: "match-1",
      rematchVotes: ["p1"],
      code: "WXYZ6789",
    });
    const updated = await store.findRoomByCode("WXYZ6789");
    expect(updated).toMatchObject({
      id: "room-1",
      code: "WXYZ6789",
      currentMatchId: "match-1",
      rematchVotes: ["p1"],
      updatedAt: 1500,
      expiresAt: 6000,
    });
    expect(await store.findRoomByCode("ABCD2345")).toBeNull();
    await expect(store.updateRoom({ ...room, id: "missing" })).rejects.toThrow(/not found/);
  });

  it("expires rooms and their matches lazily", async () => {
    let now = 1000;
    const store = new MemoryOnlineStore({
      now: () => now,
      newId: () => "room-1",
      roomTtlMs: 500,
    });
    const room = await store.createRoom({ code: "ABCD2345", hostSeat: "p1", seats: {} });
    const match = await store.createMatch(newMatch("match-1", room.id));
    expect(await store.getMatch(match.id)).not.toBeNull();
    now = 1501;
    expect(await store.findRoomByCode("ABCD2345")).toBeNull();
    expect(await store.getMatch(match.id)).toBeNull();
  });

  it("creates matches playing with an empty log and reads them back", async () => {
    const store = new MemoryOnlineStore({ now: () => 2000 });
    const room = await store.createRoom({ code: "ABCD2345", hostSeat: "p1", seats: {} });
    const match = await store.createMatch(newMatch("match-1", room.id));
    expect(match).toMatchObject({
      id: "match-1",
      roomId: room.id,
      seq: 0,
      intents: [],
      status: "playing",
      result: null,
      finalHash: null,
      updatedAt: 2000,
    });
    expect(await store.getMatch("match-1")).toEqual(match);
    expect(await store.getMatch("missing")).toBeNull();
    await expect(store.createMatch(newMatch("match-1", room.id))).rejects.toThrow(/already exists/);
  });

  it("guards appendIntent with expectedSeq and keeps the log ordered", async () => {
    let now = 2000;
    const store = new MemoryOnlineStore({ now: () => now });
    const room = await store.createRoom({ code: "ABCD2345", hostSeat: "p1", seats: {} });
    await store.createMatch(newMatch("match-1", room.id));

    now = 2100;
    expect(await store.appendIntent("match-1", 0, INTENT, progress(1))).toBe(true);
    const afterOne = await store.getMatch("match-1");
    expect(afterOne).toMatchObject({
      seq: 1,
      intents: [INTENT],
      status: "playing",
      result: null,
      finalHash: null,
      updatedAt: 2100,
    });

    // Repeating the same write after a lost reply is idempotent.
    expect(await store.appendIntent("match-1", 0, INTENT, progress(1))).toBe(true);
    expect(await store.getMatch("match-1")).toEqual(afterOne);
    expect(await store.appendIntent("match-1", 0, OTHER_INTENT, progress(1))).toBe(false);
    expect(await store.getMatch("match-1")).toEqual(afterOne);

    const [first, second] = await Promise.all([
      store.appendIntent("match-1", 1, INTENT, progress(2)),
      store.appendIntent("match-1", 1, OTHER_INTENT, progress(2)),
    ]);
    expect([first, second]).toEqual([true, false]);
    expect(await store.getMatch("match-1")).toMatchObject({
      seq: 2,
      intents: [INTENT, INTENT],
    });

    const result: { winner: Seat; reason: GameEndReason } = { winner: "p1", reason: "concede" };
    expect(
      await store.appendIntent(
        "match-1",
        2,
        INTENT,
        progress(3, { status: "finished", result, finalHash: "final-hash" }),
      ),
    ).toBe(true);
    expect(await store.getMatch("match-1")).toMatchObject({
      seq: 3,
      status: "finished",
      result,
      finalHash: "final-hash",
    });
    expect(await store.appendIntent("missing", 0, INTENT, progress(1))).toBe(false);
  });

  it("close clears rooms and matches", async () => {
    const store = new MemoryOnlineStore();
    const room = await store.createRoom({ code: "ABCD2345", hostSeat: "p1", seats: {} });
    await store.createMatch(newMatch("match-1", room.id));
    await store.close?.();
    expect(await store.findRoomByCode("ABCD2345")).toBeNull();
    expect(await store.getMatch("match-1")).toBeNull();
  });
});
