import { describe, expect, it } from "vitest";
import { hashState, hashValue, replay, type IntentInput } from "@/lib/sim/engine";
import {
  MatchSession,
  MemoryOnlineStore,
  type ClientMessage,
  type MatchClocks,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";

const V = 1 as const;
const TIMEOUT = 10_000;
const GRACE = 90_000;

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

interface FakeTask {
  readonly id: number;
  readonly at: number;
  readonly callback: () => void;
  canceled: boolean;
}

class FakeTimers {
  now = 1_000;
  private nextId = 1;
  readonly tasks: FakeTask[] = [];

  readonly schedule = (callback: () => void, ms: number) => {
    const task: FakeTask = { id: this.nextId++, at: this.now + ms, callback, canceled: false };
    this.tasks.push(task);
    return {
      cancel: () => {
        task.canceled = true;
      },
    };
  };

  active(): FakeTask[] {
    return this.tasks.filter((task) => !task.canceled);
  }

  async advance(ms: number, drain: () => Promise<void>): Promise<void> {
    const target = this.now + ms;
    for (;;) {
      const next = this.tasks
        .filter((task) => !task.canceled && task.at <= target)
        .sort((left, right) => left.at - right.at || left.id - right.id)[0];
      if (next === undefined) break;
      next.canceled = true;
      this.now = next.at;
      next.callback();
      await drain();
    }
    this.now = target;
  }
}

interface LatestWire {
  readonly seq: number;
  readonly legal: readonly IntentInput[];
  readonly clocks: MatchClocks;
  readonly log: readonly { readonly intent: { readonly type: string; readonly seat: string } }[];
  readonly phase: string;
  readonly status: string;
}

interface RoomFixture {
  readonly manager: RoomManager;
  readonly timers: FakeTimers;
  readonly p1: TestConnection;
  readonly p2: TestConnection;
  readonly code: string;
  readonly token1: string;
  readonly token2: string;
}

function hello(
  action: "create" | "join" | "resume" | "spectate",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

function fromSnapshot(snapshot: MatchSnapshot): LatestWire {
  return {
    seq: snapshot.seq,
    legal: snapshot.legal,
    clocks: snapshot.clocks,
    log: snapshot.log,
    phase: snapshot.view.turn.phase,
    status: snapshot.view.status.kind,
  };
}

function latest(connection: TestConnection): LatestWire | null {
  let current: LatestWire | null = null;
  let log: LatestWire["log"] = [];
  for (const message of connection.messages) {
    if (message.type === "welcome" && message.snapshot !== undefined) {
      current = fromSnapshot(message.snapshot);
      log = message.snapshot.log;
    } else if (message.type === "matchStart") {
      current = fromSnapshot(message.snapshot);
      log = message.snapshot.log;
    } else if (message.type === "state") {
      log = [...log, message.entry];
      current = {
        seq: message.seq,
        legal: message.legal,
        clocks: message.clocks,
        log,
        phase: message.view.turn.phase,
        status: message.view.status.kind,
      };
    }
  }
  return current;
}

async function fixture(
  managerOptions: {
    readonly actionTimeoutMs?: number;
    readonly onError?: (error: unknown) => void;
  } = {},
): Promise<RoomFixture> {
  const timers = new FakeTimers();
  const store = new MemoryOnlineStore({ now: () => timers.now });
  const manager = new RoomManager({
    store,
    now: () => timers.now,
    schedule: timers.schedule,
    actionTimeoutMs: TIMEOUT,
    disconnectGraceMs: GRACE,
    onError: () => {},
    sweepIntervalMs: 0,
    ...managerOptions,
  });
  const p1 = new TestConnection("p1");
  await manager.handleMessage(p1, hello("create", { name: "Alice", seed: 7 }));
  const welcome = p1.messages.find((message) => message.type === "welcome");
  if (welcome?.type !== "welcome") throw new Error("missing welcome for p1");
  const code = welcome.roomCode;
  const token1 = welcome.token!;
  const p2 = new TestConnection("p2");
  await manager.handleMessage(p2, hello("join", { roomCode: code, name: "Bob" }));
  const welcome2 = p2.messages.find((message) => message.type === "welcome");
  if (welcome2?.type !== "welcome") throw new Error("missing welcome for p2");
  return { manager, timers, p1, p2, code, token1, token2: welcome2.token! };
}

async function startMatch(fixture: RoomFixture): Promise<void> {
  await fixture.manager.handleMessage(fixture.p1, { type: "ready", v: V, ready: true });
  await fixture.manager.handleMessage(fixture.p2, { type: "ready", v: V, ready: true });
}

async function sendIntent(
  fixture: RoomFixture,
  connection: TestConnection,
  current: LatestWire,
  intent: IntentInput,
  intentId: string,
): Promise<void> {
  await fixture.manager.handleMessage(connection, {
    type: "intent",
    v: V,
    intentId,
    expectedSeq: current.seq,
    intent,
  });
}

function activeRoom(fixture: RoomFixture) {
  const room = fixture.manager.runtime.roomsByCode.get(fixture.code);
  if (room === undefined) throw new Error("active room missing");
  return room;
}

describe("action timers extension (I6a)", () => {
  it("arms an action deadline in the snapshot for every connected seat with a legal action", async () => {
    const f = await fixture();
    await startMatch(f);

    const p1Start = f.p1.messages.find((message) => message.type === "matchStart");
    const p2Start = f.p2.messages.find((message) => message.type === "matchStart");
    expect(p1Start?.type).toBe("matchStart");
    expect(p2Start?.type).toBe("matchStart");
    if (p1Start?.type !== "matchStart" || p2Start?.type !== "matchStart") return;
    const armed = {
      actionDeadlineAt: { p1: f.timers.now + TIMEOUT, p2: f.timers.now + TIMEOUT },
      disconnectDeadlineAt: {},
    };
    expect(p1Start.snapshot.clocks).toEqual(armed);
    expect(p2Start.snapshot.clocks).toEqual(armed);
    expect(f.timers.active()).toHaveLength(2);

    // p1 picks a battlefield: p1 has no action left, so only p2 keeps a clock.
    const p1State = latest(f.p1)!;
    const p1Pick = p1State.legal.find((intent) => intent.type === "chooseBattlefield")!;
    await sendIntent(f, f.p1, p1State, p1Pick, "pick-1");
    expect(latest(f.p1)?.clocks).toEqual({
      actionDeadlineAt: { p2: f.timers.now + TIMEOUT },
      disconnectDeadlineAt: {},
    });
    expect(f.timers.active()).toHaveLength(1);

    // p2 picks too: only the coin winner may choose the turn order.
    const p2State = latest(f.p2)!;
    const p2Pick = p2State.legal.find((intent) => intent.type === "chooseBattlefield")!;
    await sendIntent(f, f.p2, p2State, p2Pick, "pick-2");
    const afterPicks = latest(f.p1)!;
    expect(afterPicks.phase).toBe("turnOrder");
    expect(Object.keys(afterPicks.clocks.actionDeadlineAt)).toHaveLength(1);
    expect(Object.values(afterPicks.clocks.actionDeadlineAt)[0]).toBe(f.timers.now + TIMEOUT);
    expect(f.timers.active()).toHaveLength(1);
  });

  it("applies a legal timeout intent on expiration and replay keeps the state hash", async () => {
    const f = await fixture();
    await startMatch(f);

    for (let step = 0; step < 20; step += 1) {
      const current = latest(f.p1)!;
      if (current.phase === "main") break;
      const beforeSeq = current.seq;
      await f.timers.advance(TIMEOUT, () => f.manager.drain());
      // #1030: both pending mulligans may time out in the same tick (seq + 2).
      expect(latest(f.p1)!.seq).toBeGreaterThan(beforeSeq);
      expect(latest(f.p2)!.seq).toBe(latest(f.p1)!.seq);
    }
    const current = latest(f.p1)!;
    expect(current.phase).toBe("main");
    expect(current.status).toBe("playing");
    expect(current.log.length).toBe(current.seq);
    for (const entry of current.log) expect(entry.intent.type).not.toBe("concede");
    // Only the turn player has an action now, and a fresh deadline is armed.
    expect(Object.keys(current.clocks.actionDeadlineAt)).toHaveLength(1);
    expect(Object.values(current.clocks.actionDeadlineAt)[0]).toBe(f.timers.now + TIMEOUT);

    const room = activeRoom(f);
    const session = room.session!;
    const intents = session.reconstructIntents();
    expect(intents.length).toBe(current.seq);
    for (const intent of intents) expect(intent.type).not.toBe("concede");
    const replayed = replay(session.config, intents, session.defs);
    expect(hashState(replayed.state)).toBe(session.stateHash());
    const persisted = MatchSession.fromPersisted(
      {
        id: session.matchId,
        config: session.config,
        intents,
        defsHash: hashValue(session.defs),
        seq: session.state.seq,
        status: "playing",
        finalHash: null,
      },
      session.defs,
    );
    expect(persisted.stateHash()).toBe(session.stateHash());
  });

  it("pauses the absent seat on disconnect and reschedules it on resume", async () => {
    const f = await fixture();
    await startMatch(f);
    expect(f.timers.active()).toHaveLength(2);

    await f.manager.handleDisconnect(f.p2);
    // p2's action clock is paused while its grace timer runs; p1 keeps its
    // original action deadline.
    expect(f.timers.active()).toHaveLength(2);
    expect(f.manager.runtime.clocks(activeRoom(f))).toEqual({
      actionDeadlineAt: { p1: f.timers.now + TIMEOUT },
      disconnectDeadlineAt: { p2: f.timers.now + GRACE },
    });

    // p1 times out and picks a battlefield; the absent p2 gets no timeout.
    await f.timers.advance(TIMEOUT, () => f.manager.drain());
    expect(latest(f.p1)!.seq).toBe(1);
    expect(f.timers.active()).toHaveLength(1);
    expect(f.manager.runtime.clocks(activeRoom(f))).toEqual({
      actionDeadlineAt: {},
      disconnectDeadlineAt: { p2: f.timers.now - TIMEOUT + GRACE },
    });
    await f.timers.advance(TIMEOUT * 3, () => f.manager.drain());
    expect(latest(f.p1)!.seq).toBe(1);

    // p2 resumes: its deadline is armed again from the resume time.
    const resumed = new TestConnection("p2-resumed", "test-p2");
    await f.manager.handleMessage(resumed, hello("resume", { roomCode: f.code, token: f.token2 }));
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type !== "welcome") return;
    expect(welcome.snapshot?.clocks).toEqual({
      actionDeadlineAt: { p2: f.timers.now + TIMEOUT },
      disconnectDeadlineAt: {},
    });
    expect(f.timers.active()).toHaveLength(1);

    await f.timers.advance(TIMEOUT, () => f.manager.drain());
    expect(latest(f.p1)!.seq).toBe(2);
    expect(latest(resumed)!.seq).toBe(2);
    expect(latest(f.p1)!.phase).toBe("turnOrder");
  });

  it("cancels timers when the match finishes and when a new match starts", async () => {
    const f = await fixture();
    await startMatch(f);
    expect(f.timers.active()).toHaveLength(2);

    const state = latest(f.p2)!;
    await sendIntent(f, f.p2, state, { type: "concede", seat: "p2" }, "concede-1");
    expect(latest(f.p1)!.status).toBe("finished");
    expect(f.timers.active()).toHaveLength(0);
    expect(f.manager.runtime.clocks(activeRoom(f))).toEqual({
      actionDeadlineAt: {},
      disconnectDeadlineAt: {},
    });
    const finishedSeq = latest(f.p1)!.seq;
    await f.timers.advance(TIMEOUT * 5, () => f.manager.drain());
    expect(latest(f.p1)!.seq).toBe(finishedSeq);

    // A rematch replaces the session; timers from the old match are canceled
    // and fresh deadlines are armed for the new one.
    const replayFixture = await fixture();
    await startMatch(replayFixture);
    expect(replayFixture.timers.active()).toHaveLength(2);
    const oldTasks = replayFixture.timers.active();
    const room = activeRoom(replayFixture);
    const session = room.session!;
    const nextConfig = { ...session.config, seed: 99 };
    const nextSession = MatchSession.fromConfig(nextConfig, session.defs, undefined, {
      matchId: "rematch-match-2",
    });
    room.session = nextSession;
    room.status = "playing";
    await replayFixture.manager.runtime.notifyMatchStarted(room, nextSession);
    for (const task of oldTasks) expect(task.canceled).toBe(true);
    expect(replayFixture.timers.active()).toHaveLength(2);
    expect(replayFixture.manager.runtime.clocks(room)).toEqual({
      actionDeadlineAt: {
        p1: replayFixture.timers.now + TIMEOUT,
        p2: replayFixture.timers.now + TIMEOUT,
      },
      disconnectDeadlineAt: {},
    });
  });

  it("keeps each pending mulligan seat's own deadline independent (#1030)", async () => {
    const f = await fixture();
    await startMatch(f);
    const bf1 = latest(f.p1)!.legal.find((intent) => intent.type === "chooseBattlefield")!;
    await sendIntent(f, f.p1, latest(f.p1)!, bf1, "bf-p1");
    const bf2 = latest(f.p2)!.legal.find((intent) => intent.type === "chooseBattlefield")!;
    await sendIntent(f, f.p2, latest(f.p2)!, bf2, "bf-p2");
    const coin = latest(f.p1)!.legal.some((intent) => intent.type === "chooseTurnOrder")
      ? f.p1
      : f.p2;
    const order = latest(coin)!.legal.find((intent) => intent.type === "chooseTurnOrder")!;
    await sendIntent(f, coin, latest(coin)!, order, "order");
    const mulligan = latest(f.p1)!;
    expect(mulligan.phase).toBe("mulligan");
    const deadline = f.timers.now + TIMEOUT;
    expect(mulligan.clocks).toEqual({
      actionDeadlineAt: { p1: deadline, p2: deadline },
      disconnectDeadlineAt: {},
    });

    // Halfway through, p1 locks in; p2's deadline stays the original one.
    await f.timers.advance(TIMEOUT / 2, () => f.manager.drain());
    const p1Keep = latest(f.p1)!.legal.find(
      (intent) => intent.type === "mulligan" && intent.cardIds.length === 0,
    )!;
    await sendIntent(f, f.p1, latest(f.p1)!, p1Keep, "p1-keep");
    const afterP1 = latest(f.p1)!;
    expect(afterP1.phase).toBe("mulligan");
    expect(afterP1.clocks).toEqual({
      actionDeadlineAt: { p2: deadline },
      disconnectDeadlineAt: {},
    });
    expect(afterP1.legal.some((intent) => intent.type === "mulligan")).toBe(false);

    // p2 times out on its own deadline (empty mulligan), resolving both atomically.
    await f.timers.advance(TIMEOUT / 2, () => f.manager.drain());
    const ready = latest(f.p1)!;
    expect(ready.phase).toBe("ready");
    expect(latest(f.p2)!.phase).toBe("ready");
    const log = activeRoom(f).session!.reconstructIntents();
    expect(log.at(-1)).toMatchObject({ type: "mulligan", seat: "p2", cardIds: [] });
    expect(log.some((intent) => intent.type === "concede")).toBe(false);
    expect(ready.seq).toBe(mulligan.seq + 2);
  });

  it("does not arm deadlines for attribute-less lobby or finished snapshots", async () => {
    const f = await fixture();
    // Before the match starts: lobby has no clocks.
    const room = activeRoom(f);
    expect(f.manager.runtime.clocks(room)).toEqual({
      actionDeadlineAt: {},
      disconnectDeadlineAt: {},
    });
    expect(f.timers.active()).toHaveLength(0);
  });
});
