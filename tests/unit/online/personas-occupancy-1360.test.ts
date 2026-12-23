/**
 * #1360: persona não tem socket, mas ocupa o assento enquanto a partida dela
 * está em curso. Relógio e agendador injetados; nenhuma espera real.
 */
import { describe, expect, it } from "vitest";
import { MemoryOnlineStore, PROTOCOL_VERSION, type ServerMessage } from "@/lib/sim/online";
import { heuristicPersonaPlayer } from "@/server/online/personas";
import { TEST_NICKS } from "./persona-test-nicks";
import { QueueService } from "@/server/online/queue-service";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import type { ActiveRoom } from "@/server/online/room-types";

const V = PROTOCOL_VERSION;
const NOON = Date.UTC(2026, 11, 22, 12, 0, 0);

class TestConnection implements RoomConnection {
  readonly messages: ServerMessage[] = [];
  readonly accountId: string;

  constructor(readonly id: string) {
    this.accountId = `account-${id}`;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(): void {}
}

interface Scheduled {
  readonly at: number;
  readonly order: number;
  readonly callback: () => void;
  cancelled: boolean;
}

function makeClock() {
  let current = NOON;
  let order = 0;
  const schedules: Scheduled[] = [];
  return {
    schedules,
    now: () => current,
    set: (at: number) => {
      current = at;
    },
    schedule: (callback: () => void, ms: number) => {
      const item: Scheduled = {
        at: current + Math.max(0, ms),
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
    },
  };
}

type Clock = ReturnType<typeof makeClock>;

function makeHarness(
  options: {
    readonly clock?: Clock;
    readonly store?: MemoryOnlineStore;
    readonly tables?: number;
  } = {},
) {
  const clock = options.clock ?? makeClock();
  const store =
    options.store ?? new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: clock.now });
  const manager = new RoomManager({
    store,
    now: clock.now,
    schedule: clock.schedule,
    onError: (error) => {
      throw error;
    },
    sweepIntervalMs: 0,
    personaPlayer: heuristicPersonaPlayer,
    persona: {
      enabled: true,
      maxConcurrentMatches: 3,
      tables: options.tables ?? 1,
      rankedMatches: false,
      waitMinMs: 0,
      waitMaxMs: 0,
      turnTimeScale: 1,
      rematchRefuseRate: 0,
    },
  });
  const queue = new QueueService(manager.runtime, {
    now: clock.now,
    schedule: clock.schedule,
    personaRandom: () => 0.5,
  });
  return { clock, store, manager, queue };
}

type Harness = ReturnType<typeof makeHarness>;

/** Runs every due timer and sweeps every 10 s, like the server does. */
async function advance(harness: Harness, ms: number): Promise<void> {
  const { clock, manager } = harness;
  const target = clock.now() + ms;
  let nextSweep = clock.now() + 10_000;
  await manager.drain();
  for (;;) {
    const next = clock.schedules
      .filter((item) => !item.cancelled && item.at <= target)
      .sort((a, b) => a.at - b.at || a.order - b.order)[0];
    if (next !== undefined && next.at <= nextSweep) {
      next.cancelled = true;
      clock.set(next.at);
      next.callback();
    } else if (nextSweep <= target) {
      clock.set(nextSweep);
      nextSweep += 10_000;
      await manager.sweepExpired();
    } else {
      break;
    }
    await manager.drain();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await manager.drain();
  }
  clock.set(target);
}

function tables(harness: Harness): ActiveRoom[] {
  return [...harness.manager.runtime.roomsByCode.values()].filter(
    (room) => room.status === "playing" && harness.manager.runtime.personaSeats(room).length === 2,
  );
}

async function theTable(harness: Harness): Promise<ActiveRoom> {
  await advance(harness, 0);
  const [room] = tables(harness);
  if (room === undefined) throw new Error("no persona table");
  return room;
}

async function spectate(harness: Harness, code: string, id: string): Promise<TestConnection> {
  const connection = new TestConnection(id);
  await harness.manager.handleMessage(connection, {
    type: "hello",
    v: V,
    action: "spectate",
    roomCode: code,
  });
  await harness.manager.drain();
  expect(connection.messages.some((message) => message.type === "welcome")).toBe(true);
  return connection;
}

async function leaveTab(harness: Harness, connection: TestConnection): Promise<void> {
  await harness.manager.handleDisconnect(connection);
  await harness.manager.drain();
}

async function finish(harness: Harness, room: ActiveRoom): Promise<void> {
  for (let minute = 0; minute < 180 && room.status === "playing"; minute += 1) {
    await advance(harness, 60_000);
  }
  expect(room.status).toBe("finished");
}

async function historyOf(harness: Harness, matchId: string) {
  return (await harness.store.listMatchHistory()).filter((row) => row.matchId === matchId);
}

async function personaMatch(harness: Harness) {
  const connection = new TestConnection("alice");
  await harness.manager.handleMessage(connection, {
    type: "queue",
    v: V,
    action: "join",
    name: "Alice",
    deck: { kind: "starter", id: "annie" },
    mode: "casual",
  });
  await advance(harness, 0);
  const matched = connection.messages.find(
    (message): message is Extract<ServerMessage, { type: "queue" }> =>
      message.type === "queue" && message.state === "matched",
  );
  if (matched?.roomCode === undefined || matched.token === undefined) {
    throw new Error("no persona match");
  }
  const room = harness.manager.runtime.roomsByCode.get(matched.roomCode)!;
  return { connection, room, code: matched.roomCode, token: matched.token };
}

async function resume(harness: Harness, code: string, token: string): Promise<TestConnection> {
  const connection = new TestConnection("alice");
  await harness.manager.handleMessage(connection, {
    type: "hello",
    v: V,
    action: "resume",
    roomCode: code,
    token,
  });
  await harness.manager.drain();
  return connection;
}

describe("#1360 persona tables and spectators", () => {
  it("keeps playing, finishes and records history after a spectator closes the tab", async () => {
    const harness = makeHarness();
    const room = await theTable(harness);
    const { code } = room.record;
    const matchId = room.session!.matchId;

    await leaveTab(harness, await spectate(harness, code, "watcher"));
    const seq = room.session!.seq;
    await advance(harness, 60_000);

    expect(harness.manager.runtime.roomsByCode.get(code)).toBe(room);
    expect(await harness.store.findRoomByCode(code)).not.toBeNull();
    expect(room.session!.seq).toBeGreaterThan(seq);
    await finish(harness, room);
    expect(await historyOf(harness, matchId)).toHaveLength(1);
  }, 60_000);

  it("survives three spectators joining, reloading and leaving in turn", async () => {
    const harness = makeHarness();
    const room = await theTable(harness);
    const { code } = room.record;
    const watchers: TestConnection[] = [];
    for (const id of ["one", "two", "three"]) watchers.push(await spectate(harness, code, id));
    for (const [index, watcher] of watchers.entries()) {
      await leaveTab(harness, watcher);
      watchers[index] = await spectate(harness, code, `reload-${index}`);
      await advance(harness, 15_000);
    }
    for (const watcher of watchers) {
      await leaveTab(harness, watcher);
      await advance(harness, 40_000);
    }

    expect(harness.manager.runtime.roomsByCode.get(code)).toBe(room);
    expect(tables(harness)).toEqual([room]);
  }, 60_000);

  it("does not lose the table on a server restart while someone watches", async () => {
    const clock = makeClock();
    const store = new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: clock.now });
    const first = makeHarness({ clock, store });
    const room = await theTable(first);
    const { code } = room.record;
    const watcher = await spectate(first, code, "watcher");
    // Shutdown: timers die with the process, then the sockets are closed.
    first.queue.close();
    await leaveTab(first, watcher);
    for (const item of clock.schedules) item.cancelled = true;
    clock.set(clock.now() + 120_000);

    const second = makeHarness({ clock, store });
    await second.manager.sweepExpired();
    const restored = await theTable(second);
    expect(restored.record.code).toBe(code);
    expect(restored.session!.matchId).toBe(room.session!.matchId);
    expect(tables(second)).toHaveLength(1);
  });

  it("opens a new table when one is discarded for any other reason", async () => {
    const harness = makeHarness();
    const room = await theTable(harness);
    harness.manager.runtime.roomsByCode.delete(room.record.code);

    await advance(harness, 60_000);

    const replaced = tables(harness);
    expect(replaced).toHaveLength(1);
    expect(replaced[0]!.record.code).not.toBe(room.record.code);
  });

  it("keeps one in-memory room when two loads of the same code race", async () => {
    const clock = makeClock();
    const store = new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: clock.now });
    const first = makeHarness({ clock, store });
    const { code } = (await theTable(first)).record;
    first.queue.close();
    const runtime = makeHarness({ clock, store, tables: 0 }).manager.runtime;
    const [a, b] = await Promise.all([runtime.findRoom(code), runtime.findRoom(code)]);
    expect(a).toBe(b);
  });
});

describe("#1360 a person against a persona", () => {
  it("continues when the person comes back within 60 s", async () => {
    const harness = makeHarness({ tables: 0 });
    const { connection, room, code, token } = await personaMatch(harness);
    await leaveTab(harness, connection);
    await advance(harness, 60_000);
    expect(harness.manager.runtime.roomsByCode.get(code)).toBe(room);

    const back = await resume(harness, code, token);
    expect(back.messages.some((message) => message.type === "welcome")).toBe(true);
    await advance(harness, 60_000);
    expect(room.status).toBe("playing");
  });

  it.each([
    ["drops", (harness: Harness, connection: TestConnection) => leaveTab(harness, connection)],
    [
      "leaves on purpose",
      (harness: Harness, connection: TestConnection) =>
        harness.manager.handleMessage(connection, { type: "leave", v: V }),
    ],
  ])("lets the persona win 90 s after the person %s, with history", async (_label, depart) => {
    const harness = makeHarness({ tables: 0 });
    const { connection, room } = await personaMatch(harness);
    const matchId = room.session!.matchId;
    await depart(harness, connection);
    await advance(harness, 89_000);
    expect(room.status).toBe("playing");
    expect(await historyOf(harness, matchId)).toHaveLength(0);

    await advance(harness, 2_000);
    expect(room.status).toBe("finished");
    const history = await historyOf(harness, matchId);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ winnerSeat: "p2", endReason: "concede" });
    // A finished room keeps today's short TTL.
    await advance(harness, 60_000);
    expect(harness.manager.runtime.roomsByCode.has(room.record.code)).toBe(false);
  });

  it("starts the grace when the room is rehydrated only by a spectator", async () => {
    const clock = makeClock();
    const store = new MemoryOnlineStore({ personaNicks: TEST_NICKS, now: clock.now });
    const first = makeHarness({ clock, store, tables: 0 });
    const { code, room } = await personaMatch(first);
    first.queue.close();
    for (const item of clock.schedules) item.cancelled = true;

    const second = makeHarness({ clock, store, tables: 0 });
    await spectate(second, code, "watcher");
    const restored = second.manager.runtime.roomsByCode.get(code)!;
    await advance(second, 91_000);

    expect(restored.status).toBe("finished");
    expect(await historyOf(second, room.session!.matchId)).toHaveLength(1);
  });
});
