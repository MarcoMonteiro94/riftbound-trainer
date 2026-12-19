import { describe, expect, it } from "vitest";
import type { GameState, IntentInput } from "@/lib/sim/engine";
import { MemoryOnlineStore, type ClientMessage, type ServerMessage } from "@/lib/sim/online";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import type { RoomScheduleHandle } from "@/server/online/room-types";

class TestConnection implements RoomConnection {
  readonly id: string;
  readonly messages: ServerMessage[] = [];
  readonly closed: { code?: number; reason?: string }[] = [];

  constructor(id: string) {
    this.id = id;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(code?: number, reason?: string): void {
    this.closed.push({ code, reason });
  }
}

interface LatestWire {
  readonly matchId: string;
  readonly seq: number;
  readonly view: GameState;
  readonly legal: readonly IntentInput[];
  readonly clocks: Extract<ServerMessage, { type: "state" }>["clocks"];
  readonly presence: Extract<ServerMessage, { type: "state" }>["presence"];
}

const V = 1 as const;

function hello(
  action: "create" | "join" | "resume",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

interface FakeClock {
  now(): number;
  schedule: (callback: () => void, ms: number) => RoomScheduleHandle;
  advance(ms: number): void;
}

function fakeClock(start = 1_000): FakeClock {
  let time = start;
  let nextId = 1;
  const timers = new Map<number, { at: number; callback: () => void }>();
  return {
    now: () => time,
    schedule(callback, ms) {
      const id = nextId++;
      timers.set(id, { at: time + ms, callback });
      return {
        cancel() {
          timers.delete(id);
        },
      };
    },
    advance(ms) {
      const target = time + ms;
      for (;;) {
        let next: { id: number; at: number; callback: () => void } | null = null;
        for (const [id, timer] of timers) {
          if (timer.at > target) continue;
          if (next === null || timer.at < next.at) next = { id, ...timer };
        }
        if (next === null) break;
        timers.delete(next.id);
        time = Math.max(time, next.at);
        next.callback();
      }
      time = target;
    },
  };
}

async function createFixture(options: { seed?: number; graceMs?: number; clock?: FakeClock } = {}) {
  const clock = options.clock ?? fakeClock();
  const store = new MemoryOnlineStore({ now: () => 1_000 });
  const manager = new RoomManager({
    store,
    now: clock.now,
    schedule: clock.schedule,
    onError: () => {},
    sweepIntervalMs: 0,
    disconnectGraceMs: options.graceMs ?? 5_000,
  });
  const p1 = new TestConnection("p1");
  await manager.handleMessage(p1, hello("create", { name: "Alice", seed: options.seed ?? 7 }));
  const welcome1 = p1.messages.find((message) => message.type === "welcome");
  if (welcome1?.type !== "welcome") throw new Error("missing welcome for p1");
  const code = welcome1.roomCode;
  const token1 = welcome1.token!;
  const p2 = new TestConnection("p2");
  await manager.handleMessage(p2, hello("join", { roomCode: code, name: "Bob" }));
  const welcome2 = p2.messages.find((message) => message.type === "welcome");
  if (welcome2?.type !== "welcome") throw new Error("missing welcome for p2");
  await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
  await manager.handleMessage(p2, { type: "ready", v: V, ready: true });
  return { manager, store, clock, p1, p2, code, token1, token2: welcome2.token! };
}

function latest(connection: TestConnection): LatestWire | null {
  let current: LatestWire | null = null;
  for (const message of connection.messages) {
    if (message.type === "welcome" && message.snapshot !== undefined) {
      const snapshot = message.snapshot;
      current = {
        matchId: snapshot.matchId,
        seq: snapshot.seq,
        view: snapshot.view,
        legal: snapshot.legal,
        clocks: snapshot.clocks,
        presence: snapshot.presence,
      };
    } else if (message.type === "matchStart") {
      const snapshot = message.snapshot;
      current = {
        matchId: snapshot.matchId,
        seq: snapshot.seq,
        view: snapshot.view,
        legal: snapshot.legal,
        clocks: snapshot.clocks,
        presence: snapshot.presence,
      };
    } else if (message.type === "state") {
      current = {
        matchId: message.matchId,
        seq: message.seq,
        view: message.view,
        legal: message.legal,
        clocks: message.clocks,
        presence: message.presence,
      };
    }
  }
  return current;
}

async function pickBattlefield(
  manager: RoomManager,
  connection: TestConnection,
  intentId: string,
): Promise<void> {
  const state = latest(connection);
  if (state === null) throw new Error("missing state");
  const intent = state.legal.find((candidate) => candidate.type === "chooseBattlefield");
  if (intent === undefined) throw new Error("missing chooseBattlefield");
  await manager.handleMessage(connection, {
    type: "intent",
    v: V,
    intentId,
    expectedSeq: state.seq,
    intent,
  });
}

describe("RoomManager disconnect grace (I6b)", () => {
  it("marks the seat disconnected and exposes a deadline on the clocks, without conceding early", async () => {
    const clock = fakeClock(1_000);
    const fixture = await createFixture({ graceMs: 5_000, clock });
    await fixture.manager.handleDisconnect(fixture.p2);
    await fixture.manager.drain();

    const room = fixture.manager.runtime.roomsByCode.get(fixture.code)!;
    expect(room.conns.p2).toBeUndefined();
    expect(fixture.manager.runtime.presenceFor(room).seats.p2.connected).toBe(false);
    expect(fixture.manager.runtime.clocks(room).disconnectDeadlineAt).toEqual({ p2: 6_000 });

    await pickBattlefield(fixture.manager, fixture.p1, "p1-pick");
    const state = latest(fixture.p1)!;
    expect(state.seq).toBe(1);
    expect(state.view.status.kind).toBe("setup");
    expect(state.presence.seats.p2.connected).toBe(false);
    expect(state.clocks.disconnectDeadlineAt).toEqual({ p2: 6_000 });

    clock.advance(4_999);
    await fixture.manager.drain();
    expect(latest(fixture.p1)?.view.status.kind).toBe("setup");
  });

  it("cancels the grace on resume inside the deadline and returns the current snapshot", async () => {
    const clock = fakeClock(1_000);
    const fixture = await createFixture({ graceMs: 5_000, clock });
    await fixture.manager.handleDisconnect(fixture.p2);
    await fixture.manager.drain();
    await pickBattlefield(fixture.manager, fixture.p1, "p1-pick");
    expect(latest(fixture.p1)?.seq).toBe(1);

    const resumed = new TestConnection("p2-resumed");
    await fixture.manager.handleMessage(
      resumed,
      hello("resume", { roomCode: fixture.code, token: fixture.token2 }),
    );
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type !== "welcome") throw new Error("missing welcome");
    expect(welcome.snapshot?.seq).toBe(1);
    expect(welcome.snapshot?.view.status.kind).toBe("setup");
    expect(welcome.snapshot?.presence.seats.p2.connected).toBe(true);
    expect(welcome.snapshot?.clocks.disconnectDeadlineAt).toEqual({});

    clock.advance(30_000);
    await fixture.manager.drain();
    expect(latest(fixture.p1)?.seq).toBe(1);
    expect(latest(resumed)?.seq).toBe(1);
    expect(latest(fixture.p1)?.view.status.kind).toBe("setup");
  });

  it("concedes for the absent seat when the grace expires and finishes the match", async () => {
    const clock = fakeClock(1_000);
    const fixture = await createFixture({ graceMs: 5_000, clock });
    await fixture.manager.handleDisconnect(fixture.p2);
    await fixture.manager.drain();

    clock.advance(5_000);
    await fixture.manager.drain();

    const state = latest(fixture.p1)!;
    expect(state.seq).toBe(1);
    expect(state.view.status).toEqual({ kind: "finished", winner: "p1", reason: "concede" });
    expect(state.clocks.disconnectDeadlineAt).toEqual({});

    const stored = await fixture.store.getMatch(state.matchId);
    expect(stored?.status).toBe("finished");
    expect(stored?.result).toEqual({ winner: "p1", reason: "concede" });

    // A finished match never schedules another grace.
    const resumed = new TestConnection("p2-late");
    await fixture.manager.handleMessage(
      resumed,
      hello("resume", { roomCode: fixture.code, token: fixture.token2 }),
    );
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    if (welcome?.type !== "welcome") throw new Error("missing welcome");
    expect(welcome.snapshot?.view.status).toEqual({
      kind: "finished",
      winner: "p1",
      reason: "concede",
    });
    clock.advance(10_000);
    await fixture.manager.drain();
    expect(latest(fixture.p1)?.seq).toBe(1);
  });

  it("concedes for p1 when p1 is the absent seat", async () => {
    const clock = fakeClock(1_000);
    const fixture = await createFixture({ graceMs: 2_000, clock });
    await fixture.manager.handleDisconnect(fixture.p1);
    await fixture.manager.drain();

    clock.advance(2_000);
    await fixture.manager.drain();
    const state = latest(fixture.p2)!;
    expect(state.view.status).toEqual({ kind: "finished", winner: "p2", reason: "concede" });
  });

  it("ignores disconnects outside a running match (lobby) and after the match finished", async () => {
    const clock = fakeClock(1_000);
    const store = new MemoryOnlineStore({ now: () => 1_000 });
    const manager = new RoomManager({
      store,
      now: clock.now,
      schedule: clock.schedule,
      onError: () => {},
      sweepIntervalMs: 0,
      disconnectGraceMs: 1_000,
    });
    const p1 = new TestConnection("p1");
    await manager.handleMessage(p1, hello("create", { name: "Alice", seed: 7 }));
    const welcome = p1.messages.find((message) => message.type === "welcome");
    if (welcome?.type !== "welcome") throw new Error("missing welcome");
    const p2 = new TestConnection("p2");
    await manager.handleMessage(p2, hello("join", { roomCode: welcome.roomCode, name: "Bob" }));

    await manager.handleDisconnect(p2);
    await manager.drain();
    const room = manager.runtime.roomsByCode.get(welcome.roomCode)!;
    expect(manager.runtime.clocks(room).disconnectDeadlineAt).toEqual({});
    clock.advance(5_000);
    await manager.drain();
    expect(room.status).toBe("lobby");
    expect(room.session).toBeNull();
  });

  it("does not leave a pending deadline after the match is over", async () => {
    const clock = fakeClock(1_000);
    const fixture = await createFixture({ graceMs: 5_000, clock });
    const state = latest(fixture.p1)!;
    await fixture.manager.handleMessage(fixture.p1, {
      type: "intent",
      v: V,
      intentId: "concede-now",
      expectedSeq: state.seq,
      intent: { type: "concede", seat: "p1" },
    });
    await fixture.manager.drain();
    expect(latest(fixture.p2)?.view.status.kind).toBe("finished");

    await fixture.manager.handleDisconnect(fixture.p2);
    await fixture.manager.drain();
    clock.advance(10_000);
    await fixture.manager.drain();
    expect(latest(fixture.p1)?.seq).toBe(1);
    expect(
      fixture.manager.runtime.clocks(fixture.manager.runtime.roomsByCode.get(fixture.code)!)
        .disconnectDeadlineAt,
    ).toEqual({});
  });
});
