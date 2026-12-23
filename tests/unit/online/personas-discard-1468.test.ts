/**
 * #1468: persona table that cannot be resumed after a server update is expired
 * at once (no result, rating or history), freeing both personas and the slot.
 * A database error keeps the table for a later retry, and a room with only one
 * persona is never touched.
 */
import { describe, expect, it } from "vitest";
import { duelConfig } from "@/lib/sim/client/fixtures/decks";
import type { DeckList } from "@/lib/sim/cards/deck-list";
import {
  MemoryOnlineStore,
  ReplayDriftError,
  type MatchRecord,
  type RoomRecord,
} from "@/lib/sim/online";
import { PERSONA_TABLE_RETRY_MS } from "@/server/online/persona-tables";
import { PERSONAS, type Persona, type PersonaSettings } from "@/server/online/personas";
import { QueueService } from "@/server/online/queue-service";
import { RoomManager } from "@/server/online/rooms";
import { RoomRestoreError } from "@/server/online/room-runtime";

const NOON = Date.UTC(2026, 11, 22, 12, 0, 0);

const DECK_LIST: DeckList = {
  legend: "Kennen - Heart of the Tempest",
  champion: "Kennen - Keeper of Balance",
  mainDeck: [{ name: "Gust", count: 40 }],
  runes: [{ name: "Chaos Rune", count: 12 }],
  battlefields: ["Zaun Warrens", "Minefield", "Ruined Monastery"],
};

class RestoreStore extends MemoryOnlineStore {
  schemaReady = true;
  readonly updates: RoomRecord[] = [];
  readonly corruptMatches = new Set<string>();
  readonly missingMatches = new Set<string>();
  readonly failingMatches = new Set<string>();

  override async personaSchemaReady(): Promise<boolean> {
    return this.schemaReady;
  }

  override async getMatch(id: string): Promise<MatchRecord | null> {
    if (this.failingMatches.has(id)) throw new Error("database unavailable");
    if (this.missingMatches.has(id)) return null;
    const match = await super.getMatch(id);
    if (match === null || !this.corruptMatches.has(id)) return match;
    return { ...match, defsHash: "new-rules-hash" };
  }

  override async updateRoom(room: RoomRecord): Promise<void> {
    this.updates.push(room);
    await super.updateRoom(room);
  }
}

interface Scheduled {
  readonly at: number;
  readonly order: number;
  readonly callback: () => void;
  cancelled: boolean;
}

interface Clock {
  now(): number;
  set(at: number): void;
}

function makeClock(start = NOON): Clock {
  let current = start;
  return {
    now: () => current,
    set(at: number) {
      current = at;
    },
  };
}

/** Persona sem nick no store não joga (#1467). */
function storeOptions(clock: Clock) {
  const personaNicks = Object.fromEntries(PERSONAS.map((p, index) => [p.id, `Tester${index + 1}`]));
  return { now: clock.now, personaNicks };
}

interface HarnessOptions {
  readonly clock: Clock;
  readonly store: RestoreStore;
  readonly catalog: readonly Persona[];
  readonly tables?: number;
}

interface Harness {
  readonly clock: Clock;
  readonly store: RestoreStore;
  readonly schedules: Scheduled[];
  readonly manager: RoomManager;
  readonly queue: QueueService;
  readonly logs: { readonly event: string; readonly fields: Record<string, unknown> }[];
  readonly errors: unknown[];
}

function makeHarness(options: HarnessOptions): Harness {
  const { clock, store, catalog } = options;
  let order = 0;
  const schedules: Scheduled[] = [];
  const schedule = (callback: () => void, ms: number) => {
    const item: Scheduled = {
      at: clock.now() + Math.max(0, ms),
      order: ++order,
      callback,
      cancelled: false,
    };
    schedules.push(item);
    return {
      cancel() {
        item.cancelled = true;
      },
    };
  };
  const logs: { event: string; fields: Record<string, unknown> }[] = [];
  const errors: unknown[] = [];
  const persona: PersonaSettings = {
    enabled: true,
    maxConcurrentMatches: 3,
    tables: options.tables ?? 1,
    pauseTables: true,
    rankedMatches: false,
    waitMinMs: 0,
    waitMaxMs: 0,
    turnTimeScale: 1,
    tableTimeScale: 1,
    rematchRefuseRate: 0,
  };
  const manager = new RoomManager({
    store,
    now: clock.now,
    schedule,
    onError: (error) => {
      errors.push(error);
    },
    sweepIntervalMs: 0,
    persona,
    logger: {
      info: (event, fields) => logs.push({ event, fields: fields ?? {} }),
      warn: (event, fields) => logs.push({ event, fields: fields ?? {} }),
      error: (event, fields) => logs.push({ event, fields: fields ?? {} }),
    },
  });
  const queue = new QueueService(manager.runtime, {
    now: clock.now,
    schedule,
    personaRandom: () => 0.5,
    personaCatalog: catalog,
  });
  return { clock, store, schedules, manager, queue, logs, errors };
}

async function advance(harness: Harness, ms: number): Promise<void> {
  const { clock, schedules, manager } = harness;
  const target = clock.now() + ms;
  let guard = 0;
  for (;;) {
    const next = schedules
      .filter((item) => !item.cancelled && item.at <= target)
      .sort((a, b) => a.at - b.at || a.order - b.order)[0];
    if (next === undefined) break;
    next.cancelled = true;
    clock.set(next.at);
    next.callback();
    await manager.drain();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await manager.drain();
    guard += 1;
    if (guard > 5_000) throw new Error("advance: too many scheduled callbacks");
  }
  clock.set(target);
  await manager.drain();
}

function tableRooms(harness: Harness) {
  return [...harness.manager.runtime.roomsByCode.values()].filter(
    (room) =>
      room.status === "playing" &&
      room.seats.p1?.personaId !== undefined &&
      room.seats.p2?.personaId !== undefined,
  );
}

function alwaysActive(source: Persona): Persona {
  return { ...source, activeHours: { startHour: 0, endHour: 24 } };
}

describe("#1468 persona table restore failures", () => {
  const catalog: readonly Persona[] = [alwaysActive(PERSONAS[0]!), alwaysActive(PERSONAS[1]!)];

  it("discards a table whose match cannot be rebuilt and opens a new one in its slot", async () => {
    const clock = makeClock();
    const store = new RestoreStore(storeOptions(clock));
    const first = makeHarness({ clock, store, catalog, tables: 1 });
    await advance(first, 0);
    const original = tableRooms(first)[0]!;
    expect(original).toBeTruthy();
    const oldCode = original.record.code;
    const oldMatchId = original.session!.matchId;
    const oldPersonas = [original.seats.p1!.personaId!, original.seats.p2!.personaId!].sort();
    first.queue.close();

    store.corruptMatches.add(oldMatchId);
    const second = makeHarness({ clock, store, catalog, tables: 1 });
    await advance(second, 0);

    const discardUpdates = store.updates.filter(
      (room) => room.code === oldCode && room.expiresAt === clock.now(),
    );
    expect(discardUpdates).toHaveLength(1);
    expect(second.errors.some((error) => error instanceof ReplayDriftError)).toBe(true);
    expect(second.errors.some((error) => error instanceof RoomRestoreError)).toBe(false);
    const discarded = second.logs.find((entry) => entry.event === "persona_table_discarded");
    expect(discarded?.fields).toEqual({ roomCode: oldCode, matchId: oldMatchId });

    const tables = tableRooms(second);
    expect(tables).toHaveLength(1);
    expect(tables[0]!.record.code).not.toBe(oldCode);
    expect([tables[0]!.seats.p1!.personaId!, tables[0]!.seats.p2!.personaId!].sort()).toEqual(
      oldPersonas,
    );

    expect(await store.listMatchHistory()).toEqual([]);
    expect(await store.listRankedMatches()).toEqual([]);
    second.queue.close();
  });

  it("discards a table whose stored match is missing", async () => {
    const clock = makeClock();
    const store = new RestoreStore(storeOptions(clock));
    const first = makeHarness({ clock, store, catalog, tables: 1 });
    await advance(first, 0);
    const original = tableRooms(first)[0]!;
    const oldCode = original.record.code;
    const oldMatchId = original.session!.matchId;
    first.queue.close();

    store.missingMatches.add(oldMatchId);
    const second = makeHarness({ clock, store, catalog, tables: 1 });
    await advance(second, 0);

    expect(
      store.updates.some((room) => room.code === oldCode && room.expiresAt === clock.now()),
    ).toBe(true);
    expect(second.errors.some((error) => error instanceof RoomRestoreError)).toBe(true);
    expect(second.errors.some((error) => error instanceof ReplayDriftError)).toBe(false);
    const discarded = second.logs.find((entry) => entry.event === "persona_table_discarded");
    expect(discarded?.fields).toEqual({ roomCode: oldCode, matchId: oldMatchId });
    second.queue.close();
  });

  it("keeps the table when the store fails and retries the restore later", async () => {
    const clock = makeClock();
    const store = new RestoreStore(storeOptions(clock));
    const first = makeHarness({ clock, store, catalog, tables: 1 });
    await advance(first, 0);
    const original = tableRooms(first)[0]!;
    const oldCode = original.record.code;
    const oldMatchId = original.session!.matchId;
    const originalExpiresAt = (await store.findRoomByCode(oldCode))!.expiresAt;
    first.queue.close();

    store.failingMatches.add(oldMatchId);
    const second = makeHarness({ clock, store, catalog, tables: 1 });
    await advance(second, 0);

    expect(
      store.updates.some((room) => room.code === oldCode && room.expiresAt === clock.now()),
    ).toBe(false);
    expect((await store.findRoomByCode(oldCode))?.expiresAt).toBe(originalExpiresAt);
    expect(second.logs.some((entry) => entry.event === "persona_table_discarded")).toBe(false);
    expect(second.errors.length).toBeGreaterThan(0);
    expect(second.errors.every((error) => !(error instanceof RoomRestoreError))).toBe(true);
    expect(tableRooms(second)).toHaveLength(0);

    store.failingMatches.delete(oldMatchId);
    await advance(second, PERSONA_TABLE_RETRY_MS);
    const restored = tableRooms(second);
    expect(restored.map((room) => room.record.code)).toEqual([oldCode]);
    expect(restored[0]!.session!.matchId).toBe(oldMatchId);
    second.queue.close();
  });

  it("leaves a room with only one persona untouched", async () => {
    const clock = makeClock();
    const store = new RestoreStore(storeOptions(clock));
    const room = await store.createRoom({
      code: "ONEHUMAN1",
      hostSeat: "p1",
      seats: {
        p1: { name: "Tester3", tokenHash: "h1", personaId: PERSONAS[2]!.id },
        p2: { name: "Alice", tokenHash: "h2", accountId: "account-alice" },
      },
      mode: "casual",
    });
    const matchId = "match-one-person";
    await store.createMatch({
      id: matchId,
      roomId: room.id,
      rematchOf: null,
      config: duelConfig(7),
      deckLists: { p1: DECK_LIST, p2: DECK_LIST },
      defsHash: "x",
      createdAt: clock.now(),
    });
    await store.updateRoom({ ...room, currentMatchId: matchId });
    const before = (await store.findRoomByCode(room.code))!;
    // Faria findRoom falhar se a restauração tentasse reabrir a sala.
    store.corruptMatches.add(matchId);

    const harness = makeHarness({ clock, store, catalog, tables: 1 });
    await advance(harness, 0);

    const after = await store.findRoomByCode(room.code);
    expect(after?.expiresAt).toBe(before.expiresAt);
    expect(after?.currentMatchId).toBe(matchId);
    expect(
      store.updates.some((entry) => entry.code === room.code && entry.expiresAt <= clock.now()),
    ).toBe(false);
    expect(harness.logs.some((entry) => entry.event === "persona_table_discarded")).toBe(false);
    harness.queue.close();
  });
});
