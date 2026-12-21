import { describe, expect, it } from "vitest";
import type { GameState, IntentInput } from "@/lib/sim/engine";
import { MemoryOnlineStore, type ClientMessage, type ServerMessage } from "@/lib/sim/online";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import type { RoomScheduleHandle } from "@/server/online/room-types";

class TestConnection implements RoomConnection {
  readonly accountId: string;
  readonly id: string;
  readonly messages: ServerMessage[] = [];
  readonly closed: { code?: number; reason?: string }[] = [];

  constructor(id: string, accountId = `test-${id}`) {
    this.id = id;
    this.accountId = accountId;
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
  action: "create" | "join" | "resume" | "spectate",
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

async function createFixture(
  options: { seed?: number; graceMs?: number; actionTimeoutMs?: number; clock?: FakeClock } = {},
) {
  const clock = options.clock ?? fakeClock();
  const store = new MemoryOnlineStore({ now: () => 1_000 });
  const manager = new RoomManager({
    store,
    now: clock.now,
    schedule: clock.schedule,
    onError: () => {},
    sweepIntervalMs: 0,
    ...(options.actionTimeoutMs === undefined ? {} : { actionTimeoutMs: options.actionTimeoutMs }),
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
    } else if (message.type === "clocks" && current !== null) {
      current = {
        matchId: current.matchId,
        seq: current.seq,
        view: current.view,
        legal: current.legal,
        clocks: message.clocks,
        presence: current.presence,
      };
    }
  }
  return current;
}

async function attachSpectator(
  manager: RoomManager,
  code: string,
  id = "spectator",
): Promise<TestConnection> {
  const connection = new TestConnection(id, `test-${id}`);
  await manager.handleMessage(connection, hello("spectate", { roomCode: code }));
  const welcome = connection.messages.find((message) => message.type === "welcome");
  if (welcome?.type !== "welcome") throw new Error("missing spectator welcome");
  return connection;
}

async function resumeSeat(
  manager: RoomManager,
  code: string,
  token: string,
  id: string,
  accountId: string,
): Promise<TestConnection> {
  const connection = new TestConnection(id, accountId);
  await manager.handleMessage(connection, hello("resume", { roomCode: code, token }));
  const welcome = connection.messages.find((message) => message.type === "welcome");
  if (welcome?.type !== "welcome") throw new Error("missing resume welcome");
  return connection;
}

function lastClocksFrame(connection: TestConnection) {
  const frame = [...connection.messages].reverse().find((message) => message.type === "clocks");
  return frame?.type === "clocks" ? frame : undefined;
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

  it("broadcasts updated clocks on disconnect and resume without waiting for an action", async () => {
    const clock = fakeClock(1_000);
    const fixture = await createFixture({
      graceMs: 5_000,
      actionTimeoutMs: 10_000,
      clock,
    });
    const started = latest(fixture.p1)!;
    expect(started.seq).toBe(0);
    expect(started.clocks).toEqual({
      actionDeadlineAt: { p1: 11_000, p2: 11_000 },
      disconnectDeadlineAt: {},
    });

    await fixture.manager.handleDisconnect(fixture.p2);
    await fixture.manager.drain();
    expect(latest(fixture.p1)!.seq).toBe(0);
    expect(lastClocksFrame(fixture.p1)?.clocks).toEqual({
      actionDeadlineAt: { p1: 11_000 },
      disconnectDeadlineAt: { p2: 6_000 },
    });
    expect(latest(fixture.p1)!.clocks).toEqual(lastClocksFrame(fixture.p1)?.clocks);

    clock.advance(1_000);
    const resumed = new TestConnection("p2-resumed", "test-p2");
    await fixture.manager.handleMessage(
      resumed,
      hello("resume", { roomCode: fixture.code, token: fixture.token2 }),
    );
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type !== "welcome") throw new Error("missing welcome");
    const rearmed = {
      actionDeadlineAt: { p1: 11_000, p2: 12_000 },
      disconnectDeadlineAt: {},
    };
    expect(welcome.snapshot?.clocks).toEqual(rearmed);
    expect(lastClocksFrame(fixture.p1)?.clocks).toEqual(rearmed);
    expect(latest(fixture.p1)!.seq).toBe(0);
  });

  it("broadcasts updated clocks to a spectator on disconnect and resume", async () => {
    const clock = fakeClock(1_000);
    const fixture = await createFixture({
      graceMs: 5_000,
      actionTimeoutMs: 10_000,
      clock,
    });
    const spectator = new TestConnection("watch");
    await fixture.manager.handleMessage(spectator, hello("spectate", { roomCode: fixture.code }));
    const welcome = spectator.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type !== "welcome") throw new Error("missing welcome");
    expect(welcome.snapshot?.clocks).toEqual({
      actionDeadlineAt: { p1: 11_000, p2: 11_000 },
      disconnectDeadlineAt: {},
    });

    await fixture.manager.handleDisconnect(fixture.p2);
    await fixture.manager.drain();
    expect(lastClocksFrame(spectator)?.clocks).toEqual({
      actionDeadlineAt: { p1: 11_000 },
      disconnectDeadlineAt: { p2: 6_000 },
    });

    clock.advance(1_000);
    const resumed = new TestConnection("p2-resumed", "test-p2");
    await fixture.manager.handleMessage(
      resumed,
      hello("resume", { roomCode: fixture.code, token: fixture.token2 }),
    );
    expect(lastClocksFrame(spectator)?.clocks).toEqual({
      actionDeadlineAt: { p1: 11_000, p2: 12_000 },
      disconnectDeadlineAt: {},
    });
  });

  it("cancels the grace on resume inside the deadline and returns the current snapshot", async () => {
    const clock = fakeClock(1_000);
    const fixture = await createFixture({ graceMs: 5_000, clock });
    await fixture.manager.handleDisconnect(fixture.p2);
    await fixture.manager.drain();
    await pickBattlefield(fixture.manager, fixture.p1, "p1-pick");
    expect(latest(fixture.p1)?.seq).toBe(1);

    const resumed = new TestConnection("p2-resumed", "test-p2");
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
    const resumed = new TestConnection("p2-late", "test-p2");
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

  it("arms grace for absent seats when a persisted playing room resumes after a restart", async () => {
    const clock = fakeClock(10_000);
    const fixture = await createFixture({ graceMs: 2_500, clock });
    const started = latest(fixture.p1)!;
    expect(fixture.manager.runtime.roomsByCode.get(fixture.code)?.status).toBe("playing");

    // Simula o servidor reiniciado: outro RoomManager sobre o mesmo store.
    const restarted = new RoomManager({
      store: fixture.store,
      now: clock.now,
      schedule: clock.schedule,
      onError: () => {},
      sweepIntervalMs: 0,
      disconnectGraceMs: 2_500,
    });
    const resumed = new TestConnection("p1-restarted", "test-p1");
    await restarted.handleMessage(
      resumed,
      hello("resume", { roomCode: fixture.code, token: fixture.token1 }),
    );
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type !== "welcome") throw new Error("missing welcome");
    expect(welcome.snapshot?.seq).toBe(started.seq);
    expect(welcome.snapshot?.presence.seats.p2.connected).toBe(false);
    expect(welcome.snapshot?.clocks.disconnectDeadlineAt).toEqual({ p2: 12_500 });

    // A graça não expira antes do deadline.
    clock.advance(2_499);
    await restarted.drain();
    expect(latest(resumed)?.view.status.kind).toBe("setup");
    expect(latest(resumed)?.seq).toBe(started.seq);

    // Ao expirar, o ausente concede pelo caminho autoritativo e a partida termina.
    clock.advance(1);
    await restarted.drain();
    const finished = latest(resumed)!;
    expect(finished.seq).toBe(started.seq + 1);
    expect(finished.view.status).toEqual({ kind: "finished", winner: "p1", reason: "concede" });
    expect(finished.clocks.disconnectDeadlineAt).toEqual({});
    const stored = await fixture.store.getMatch(finished.matchId);
    expect(stored?.status).toBe("finished");
    expect(stored?.result).toEqual({ winner: "p1", reason: "concede" });

    // Sala já encerrada no restart não volta a armar graça.
    const restartedAgain = new RoomManager({
      store: fixture.store,
      now: clock.now,
      schedule: clock.schedule,
      onError: () => {},
      sweepIntervalMs: 0,
      disconnectGraceMs: 2_500,
    });
    const finishedResume = new TestConnection("p1-finished", "test-p1");
    await restartedAgain.handleMessage(
      finishedResume,
      hello("resume", { roomCode: fixture.code, token: fixture.token1 }),
    );
    const finishedWelcome = finishedResume.messages.find((message) => message.type === "welcome");
    expect(finishedWelcome?.type).toBe("welcome");
    if (finishedWelcome?.type !== "welcome") throw new Error("missing welcome");
    expect(finishedWelcome.snapshot?.clocks.disconnectDeadlineAt).toEqual({});
    clock.advance(10_000);
    await restartedAgain.drain();
    expect(latest(finishedResume)?.seq).toBe(finished.seq);
  });

  it("cancels the restarted absence grace when the missing seat resumes in time", async () => {
    const clock = fakeClock(10_000);
    const fixture = await createFixture({ graceMs: 2_500, clock });
    const started = latest(fixture.p1)!;

    const restarted = new RoomManager({
      store: fixture.store,
      now: clock.now,
      schedule: clock.schedule,
      onError: () => {},
      sweepIntervalMs: 0,
      disconnectGraceMs: 2_500,
    });
    const resumed1 = new TestConnection("p1-restarted", "test-p1");
    await restarted.handleMessage(
      resumed1,
      hello("resume", { roomCode: fixture.code, token: fixture.token1 }),
    );
    expect(
      restarted.runtime.clocks(restarted.runtime.roomsByCode.get(fixture.code)!),
    ).toMatchObject({ disconnectDeadlineAt: { p2: 12_500 } });

    clock.advance(1_000);
    const resumed2 = new TestConnection("p2-restarted", "test-p2");
    await restarted.handleMessage(
      resumed2,
      hello("resume", { roomCode: fixture.code, token: fixture.token2 }),
    );
    const welcome2 = resumed2.messages.find((message) => message.type === "welcome");
    expect(welcome2?.type).toBe("welcome");
    if (welcome2?.type !== "welcome") throw new Error("missing welcome");
    expect(welcome2.snapshot?.clocks.disconnectDeadlineAt).toEqual({});

    clock.advance(30_000);
    await restarted.drain();
    expect(latest(resumed1)?.view.status.kind).toBe("setup");
    expect(latest(resumed1)?.seq).toBe(started.seq);
    expect(latest(resumed2)?.seq).toBe(started.seq);
  });

  it("concedes for an absent p1 when p2 is the only seat that resumes after a restart", async () => {
    const clock = fakeClock(10_000);
    const fixture = await createFixture({ graceMs: 2_500, clock });
    const restarted = new RoomManager({
      store: fixture.store,
      now: clock.now,
      schedule: clock.schedule,
      onError: () => {},
      sweepIntervalMs: 0,
      disconnectGraceMs: 2_500,
    });
    const resumed2 = new TestConnection("p2-restarted", "test-p2");
    await restarted.handleMessage(
      resumed2,
      hello("resume", { roomCode: fixture.code, token: fixture.token2 }),
    );
    clock.advance(2_500);
    await restarted.drain();
    const finished = latest(resumed2)!;
    expect(finished.view.status).toEqual({ kind: "finished", winner: "p2", reason: "concede" });
  });

  it("concedes for a seat that drops before sending its mulligan choice (#1030)", async () => {
    const clock = fakeClock(1_000);
    const fixture = await createFixture({ graceMs: 5_000, clock });
    await pickBattlefield(fixture.manager, fixture.p1, "bf-p1");
    await pickBattlefield(fixture.manager, fixture.p2, "bf-p2");
    const coin = latest(fixture.p1)!.legal.some((intent) => intent.type === "chooseTurnOrder")
      ? fixture.p1
      : fixture.p2;
    const coinState = latest(coin)!;
    await fixture.manager.handleMessage(coin, {
      type: "intent",
      v: V,
      intentId: "order",
      expectedSeq: coinState.seq,
      intent: { type: "chooseTurnOrder", seat: coin.id as "p1" | "p2", order: "first" },
    });
    const atMulligan = latest(fixture.p1)!;
    expect(atMulligan.view.turn.phase).toBe("mulligan");
    expect(atMulligan.view.turn.mulliganPending).toEqual({ p1: true, p2: true });
    const keep = atMulligan.legal.find(
      (intent) => intent.type === "mulligan" && intent.cardIds.length === 0,
    )!;
    await fixture.manager.handleMessage(fixture.p1, {
      type: "intent",
      v: V,
      intentId: "p1-keep",
      expectedSeq: atMulligan.seq,
      intent: keep,
    });
    // p2 drops before choosing: the grace still concedes and the match does not hang.
    await fixture.manager.handleDisconnect(fixture.p2);
    await fixture.manager.drain();
    expect(latest(fixture.p1)?.view.turn.phase).toBe("mulligan");
    clock.advance(5_000);
    await fixture.manager.drain();
    expect(latest(fixture.p1)?.view.status).toEqual({
      kind: "finished",
      winner: "p1",
      reason: "concede",
    });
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

  it("treats both seats disconnecting the same with or without a spectator and never concedes with no seat present (#1120)", async () => {
    for (const withSpectator of [false, true] as const) {
      const clock = fakeClock(1_000);
      const fixture = await createFixture({ graceMs: 5_000, clock });
      const matchId = latest(fixture.p1)!.matchId;
      const spectator = withSpectator ? await attachSpectator(fixture.manager, fixture.code) : null;

      await fixture.manager.handleDisconnect(fixture.p1);
      await fixture.manager.handleDisconnect(fixture.p2);
      await fixture.manager.drain();

      // Mesmo caminho nos dois casos: a sala playing sai da memória (o TTL
      // abandonado fica no store) e o socket do espectador é descartado.
      expect(
        fixture.manager.runtime.roomsByCode.has(fixture.code),
        `withSpectator=${withSpectator}`,
      ).toBe(false);
      if (spectator !== null) {
        expect(spectator.closed).toHaveLength(1);
        expect(spectator.closed[0]?.code).toBe(1000);
      }
      expect((await fixture.store.findRoomByCode(fixture.code))?.expiresAt).toBe(31_000);

      clock.advance(5_500);
      await fixture.manager.drain();

      const stored = await fixture.store.getMatch(matchId);
      expect(stored?.status, `withSpectator=${withSpectator}`).toBe("playing");
      expect(stored?.result, `withSpectator=${withSpectator}`).toBeNull();
      if (spectator !== null) {
        const sawFinished = spectator.messages.some((message) => {
          if (message.type === "state") return message.view.status.kind === "finished";
          if (message.type === "welcome" || message.type === "matchStart") {
            return message.snapshot?.view.status.kind === "finished";
          }
          return false;
        });
        expect(sawFinished).toBe(false);
      }

      const resumed1 = await resumeSeat(
        fixture.manager,
        fixture.code,
        fixture.token1,
        "p1-resumed",
        "test-p1",
      );
      expect(latest(resumed1)?.seq).toBe(0);
      expect(latest(resumed1)?.view.status.kind).toBe("setup");
      const resumed2 = await resumeSeat(
        fixture.manager,
        fixture.code,
        fixture.token2,
        "p2-resumed",
        "test-p2",
      );
      expect(latest(resumed2)?.seq).toBe(0);
      expect(latest(resumed2)?.view.status.kind).toBe("setup");
      expect(latest(resumed1)?.view.status.kind).toBe("setup");
    }
  });

  it("still concedes the absent seat after grace when the other seat is present, with a spectator attached", async () => {
    const clock = fakeClock(1_000);
    const fixture = await createFixture({ graceMs: 5_000, clock });
    const spectator = await attachSpectator(fixture.manager, fixture.code);

    await fixture.manager.handleDisconnect(fixture.p2);
    await fixture.manager.drain();
    const room = fixture.manager.runtime.roomsByCode.get(fixture.code)!;
    expect(fixture.manager.runtime.clocks(room).disconnectDeadlineAt).toEqual({ p2: 6_000 });

    clock.advance(5_000);
    await fixture.manager.drain();
    const state = latest(fixture.p1)!;
    expect(state.seq).toBe(1);
    expect(state.view.status).toEqual({ kind: "finished", winner: "p1", reason: "concede" });
    expect(
      spectator.messages.some(
        (message) => message.type === "state" && message.view.status.kind === "finished",
      ),
    ).toBe(true);
  });
});
