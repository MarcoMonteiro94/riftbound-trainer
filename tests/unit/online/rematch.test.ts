import { describe, expect, it } from "vitest";
import type { IntentInput } from "@/lib/sim/engine";
import {
  MemoryOnlineStore,
  type ClientMessage,
  type MatchClocks,
  type RematchView,
  type ServerMessage,
} from "@/lib/sim/online";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import { SPECTATOR_READ_ONLY_MESSAGE } from "@/server/online/spectator-hub";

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
}

interface RoomFixture {
  readonly manager: RoomManager;
  readonly store: MemoryOnlineStore;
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

async function fixture(started = true): Promise<RoomFixture> {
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
  if (started) {
    await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
    await manager.handleMessage(p2, { type: "ready", v: V, ready: true });
  }
  return { manager, store, timers, p1, p2, code, token1, token2: welcome2.token! };
}

function lastMessage<T extends ServerMessage["type"]>(
  connection: TestConnection,
  type: T,
): Extract<ServerMessage, { type: T }> {
  for (let index = connection.messages.length - 1; index >= 0; index -= 1) {
    const message = connection.messages[index]!;
    if (message.type === type) return message as Extract<ServerMessage, { type: T }>;
  }
  throw new Error(`No ${type} message`);
}

function matchStarts(connection: TestConnection) {
  return connection.messages.filter(
    (message): message is Extract<ServerMessage, { type: "matchStart" }> =>
      message.type === "matchStart",
  );
}

function activeRoom(fixture: RoomFixture) {
  const room = fixture.manager.runtime.roomsByCode.get(fixture.code);
  if (room === undefined) throw new Error("active room missing");
  return room;
}

async function concede(f: RoomFixture, connection: TestConnection, intent: IntentInput) {
  const seq = lastMessage(connection, "matchStart").snapshot.seq;
  await f.manager.handleMessage(connection, {
    type: "intent",
    v: V,
    intentId: `intent-${seq}`,
    expectedSeq: seq,
    intent,
  });
}

describe("online rematch (#875)", () => {
  it("rejects votes while playing, in the lobby, and from a spectator/unbound connection", async () => {
    // Lobby: there is no match to rematch yet.
    const lobby = await fixture(false);
    await lobby.manager.handleMessage(lobby.p1, { type: "rematch", v: V });
    expect(lobby.p1.messages.at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
      message: "A rematch is only available after the match ends",
    });

    const f = await fixture();
    const room = activeRoom(f);
    const seqBefore = lastMessage(f.p1, "matchStart").snapshot.seq;
    const roomBefore = await f.store.findRoomByCode(f.code);

    await f.manager.handleMessage(f.p1, { type: "rematch", v: V });
    expect(f.p1.messages.at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
      message: "A rematch is only available after the match ends",
    });
    expect(room.status).toBe("playing");
    expect(room.rematch).toEqual({ status: "idle", votes: [] });
    expect(lastMessage(f.p1, "matchStart").snapshot.seq).toBe(seqBefore);
    expect(await f.store.findRoomByCode(f.code)).toEqual(roomBefore);

    // A spectator is read-only and may not vote.
    const spectator = new TestConnection("spectator");
    await f.manager.handleMessage(spectator, hello("spectate", { roomCode: f.code }));
    expect(spectator.messages.find((message) => message.type === "welcome")).toMatchObject({
      type: "welcome",
      role: "spectator",
    });
    const beforeSpectator = spectator.messages.length;
    await f.manager.handleMessage(spectator, { type: "rematch", v: V });
    expect(spectator.messages.slice(beforeSpectator).at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
      message: SPECTATOR_READ_ONLY_MESSAGE,
    });
    expect(room.rematch).toEqual({ status: "idle", votes: [] });
    expect(await f.store.findRoomByCode(f.code)).toEqual(roomBefore);
  });

  it("one vote waits and a duplicate is a no-op", async () => {
    const f = await fixture();
    await concede(f, f.p2, { type: "concede", seat: "p2" });
    const oldMatchId = activeRoom(f).record.currentMatchId!;
    const roomBeforeVote = await f.store.findRoomByCode(f.code);

    await f.manager.handleMessage(f.p1, { type: "rematch", v: V });

    const waiting: RematchView = { status: "waiting", votes: ["p1"] };
    expect(lastMessage(f.p1, "rematch").rematch).toEqual(waiting);
    expect(lastMessage(f.p2, "rematch").rematch).toEqual(waiting);
    const roomView = lastMessage(f.p2, "room").room;
    expect(roomView.rematch).toEqual(waiting);
    expect(roomView.status).toBe("finished");
    expect(roomView.matchId).toBe(oldMatchId);
    expect(matchStarts(f.p1)).toHaveLength(1);
    expect(matchStarts(f.p2)).toHaveLength(1);
    expect((await f.store.findRoomByCode(f.code))?.rematchVotes).toEqual(["p1"]);
    expect((await f.store.findRoomByCode(f.code))?.currentMatchId).toBe(oldMatchId);
    expect(await f.store.findRoomByCode(f.code)).not.toEqual(roomBeforeVote);

    const p1Messages = f.p1.messages.length;
    const p2Messages = f.p2.messages.length;
    const tasks = f.timers.tasks.length;
    await f.manager.handleMessage(f.p1, { type: "rematch", v: V });

    expect(f.p1.messages).toHaveLength(p1Messages);
    expect(f.p2.messages).toHaveLength(p2Messages);
    expect(f.timers.tasks).toHaveLength(tasks);
    expect(activeRoom(f).rematch).toEqual(waiting);
    expect((await f.store.findRoomByCode(f.code))?.rematchVotes).toEqual(["p1"]);
    expect(matchStarts(f.p1)).toHaveLength(1);
  });

  it("two votes start a fresh-seed match in the same room/decks/tokens with rematchOf, canceling old timers", async () => {
    const f = await fixture();
    const oldStart = lastMessage(f.p1, "matchStart").snapshot;
    const oldMatchId = oldStart.matchId;
    const oldTasks = f.timers.active();
    expect(oldTasks).toHaveLength(2);

    await concede(f, f.p2, { type: "concede", seat: "p2" });
    for (const task of oldTasks) expect(task.canceled).toBe(true);
    expect(f.timers.active()).toHaveLength(0);
    expect(lastMessage(f.p1, "state").view.status.kind).toBe("finished");
    const oldMatch = await f.store.getMatch(oldMatchId);
    const oldRoom = await f.store.findRoomByCode(f.code);

    await f.manager.handleMessage(f.p1, { type: "rematch", v: V });
    expect(matchStarts(f.p1)).toHaveLength(1);
    expect(matchStarts(f.p2)).toHaveLength(1);

    await f.manager.handleMessage(f.p2, { type: "rematch", v: V });

    const start1 = matchStarts(f.p1).at(-1)!.snapshot;
    const start2 = matchStarts(f.p2).at(-1)!.snapshot;
    expect(matchStarts(f.p1)).toHaveLength(2);
    expect(matchStarts(f.p2)).toHaveLength(2);
    expect(start1.matchId).toBe(start2.matchId);
    expect(start1.matchId).not.toBe(oldMatchId);
    expect(start1.seq).toBe(0);
    expect(start2.seq).toBe(0);
    expect(start1.view.status).toEqual({ kind: "setup" });
    expect(start1.log).toEqual([]);
    expect(start1.rematch).toEqual({ status: "idle", votes: [] });
    expect(start2.rematch).toEqual({ status: "idle", votes: [] });
    const clocks: MatchClocks = {
      actionDeadlineAt: { p1: f.timers.now + TIMEOUT, p2: f.timers.now + TIMEOUT },
      disconnectDeadlineAt: {},
    };
    expect(start1.clocks).toEqual(clocks);
    expect(start2.clocks).toEqual(clocks);

    // The second vote broadcasts `starting` before `matchStart`.
    const starting = f.p1.messages
      .filter(
        (message): message is Extract<ServerMessage, { type: "rematch" }> =>
          message.type === "rematch",
      )
      .at(-1)!;
    expect(starting.rematch).toEqual({ status: "starting", votes: ["p1", "p2"] });

    // Room broadcast carries the new match and a fresh public seed.
    const roomView = lastMessage(f.p1, "room").room;
    expect(roomView.status).toBe("playing");
    expect(roomView.matchId).toBe(start1.matchId);
    expect(roomView.seed).toBeDefined();
    expect(roomView.seed).not.toBe(7);
    expect(roomView.rematch).toEqual({ status: "idle", votes: [] });
    expect(roomView.seats).toEqual(lastMessage(f.p2, "room").room.seats);

    // Old timers stay canceled; the new match arms fresh deadlines.
    for (const task of oldTasks) expect(task.canceled).toBe(true);
    expect(f.timers.active()).toHaveLength(2);
    for (const task of f.timers.active()) expect(task.at).toBe(f.timers.now + TIMEOUT);

    // Store: old match intact, new match linked by `rematchOf`, same room/decks/tokens.
    expect(await f.store.getMatch(oldMatchId)).toEqual(oldMatch);
    const newMatch = await f.store.getMatch(start1.matchId);
    expect(newMatch).toMatchObject({
      id: start1.matchId,
      roomId: oldRoom!.id,
      rematchOf: oldMatchId,
      seq: 0,
      status: "playing",
      intents: [],
      result: null,
      finalHash: null,
    });
    expect(newMatch?.config.seed).toBe(roomView.seed);
    expect(newMatch?.config.seed).not.toBe(oldMatch?.config.seed);
    expect(newMatch?.config.players).toEqual(oldMatch?.config.players);
    expect(newMatch?.deckLists).toEqual(oldMatch?.deckLists);

    const storedRoom = await f.store.findRoomByCode(f.code);
    expect(storedRoom?.currentMatchId).toBe(start1.matchId);
    expect(storedRoom?.seats).toEqual(oldRoom?.seats);
    expect(storedRoom?.rematchVotes).toEqual([]);

    // The same seat token still resumes the same seat, now on the new match.
    const resumed = new TestConnection("p1-resumed", "test-p1");
    await f.manager.handleMessage(resumed, hello("resume", { roomCode: f.code, token: f.token1 }));
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type !== "welcome") return;
    expect(welcome.seat).toBe("p1");
    expect(welcome.snapshot?.matchId).toBe(start1.matchId);
    expect(welcome.snapshot?.seq).toBe(0);
    expect(welcome.snapshot?.rematch).toEqual({ status: "idle", votes: [] });
  });

  it("cancels a pending vote when the other seat leaves after the result", async () => {
    const f = await fixture();
    await concede(f, f.p1, { type: "concede", seat: "p1" });
    await f.manager.handleMessage(f.p1, { type: "rematch", v: V });
    expect(lastMessage(f.p2, "rematch").rematch).toEqual({
      status: "waiting",
      votes: ["p1"],
    });

    const before = f.p1.messages.length;
    await f.manager.handleMessage(f.p2, { type: "leave", v: V });

    expect(f.p2.closed.length).toBeGreaterThan(0);
    expect(f.p1.messages.slice(before).some((message) => message.type === "rematch")).toBe(true);
    expect(lastMessage(f.p1, "presence").presence.seats.p2).toEqual({
      connected: false,
      name: "Bob",
    });
    expect(lastMessage(f.p1, "rematch").rematch).toEqual({ status: "idle", votes: [] });
    const room = lastMessage(f.p1, "room").room;
    expect(room.status).toBe("finished");
    expect(room.rematch).toEqual({ status: "idle", votes: [] });
    expect(room.seats.p2).toMatchObject({ name: "Bob", connected: false });
    expect((await f.store.findRoomByCode(f.code))?.rematchVotes).toEqual([]);
    expect(matchStarts(f.p1)).toHaveLength(1);

    // Voting again while the opponent is gone is refused and never starts a wait.
    const beforeRetry = f.p1.messages.length;
    await f.manager.handleMessage(f.p1, { type: "rematch", v: V });
    expect(f.p1.messages.slice(beforeRetry).at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
      message: "Your opponent is not connected, so a rematch is not available",
    });
    expect(activeRoom(f).rematch).toEqual({ status: "idle", votes: [] });
    expect(lastMessage(f.p1, "rematch").rematch).toEqual({ status: "idle", votes: [] });
    expect((await f.store.findRoomByCode(f.code))?.rematchVotes).toEqual([]);
    expect(matchStarts(f.p1)).toHaveLength(1);
  });

  it("rejects a vote and never enters waiting when the opponent already left the result", async () => {
    const f = await fixture();
    await concede(f, f.p1, { type: "concede", seat: "p1" });
    const oldMatchId = activeRoom(f).record.currentMatchId;
    await f.manager.handleMessage(f.p2, { type: "leave", v: V });

    const before = f.p1.messages.length;
    await f.manager.handleMessage(f.p1, { type: "rematch", v: V });

    expect(f.p1.messages.slice(before).at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
      message: "Your opponent is not connected, so a rematch is not available",
    });
    expect(f.p1.messages.slice(before).some((message) => message.type === "rematch")).toBe(false);
    expect(activeRoom(f).rematch).toEqual({ status: "idle", votes: [] });
    expect(activeRoom(f).record.currentMatchId).toBe(oldMatchId);
    expect((await f.store.findRoomByCode(f.code))?.rematchVotes).toEqual([]);
    expect(matchStarts(f.p1)).toHaveLength(1);
  });

  it("cancels a pending vote when a seat disconnects after the result", async () => {
    const f = await fixture();
    await concede(f, f.p2, { type: "concede", seat: "p2" });
    await f.manager.handleMessage(f.p2, { type: "rematch", v: V });
    expect(lastMessage(f.p1, "rematch").rematch).toEqual({
      status: "waiting",
      votes: ["p2"],
    });

    await f.manager.handleDisconnect(f.p1);

    expect(lastMessage(f.p2, "presence").presence.seats.p1).toEqual({
      connected: false,
      name: "Alice",
    });
    expect(lastMessage(f.p2, "rematch").rematch).toEqual({ status: "idle", votes: [] });
    const room = lastMessage(f.p2, "room").room;
    expect(room.status).toBe("finished");
    expect(room.rematch).toEqual({ status: "idle", votes: [] });
    expect(room.seats.p1).toMatchObject({ name: "Alice", connected: false });
    expect((await f.store.findRoomByCode(f.code))?.rematchVotes).toEqual([]);
    expect(matchStarts(f.p2)).toHaveLength(1);

    // A vote after the opponent disconnected is refused instead of waiting forever.
    const beforeRetry = f.p2.messages.length;
    await f.manager.handleMessage(f.p2, { type: "rematch", v: V });
    expect(f.p2.messages.slice(beforeRetry).at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
      message: "Your opponent is not connected, so a rematch is not available",
    });
    expect(activeRoom(f).rematch).toEqual({ status: "idle", votes: [] });
    expect((await f.store.findRoomByCode(f.code))?.rematchVotes).toEqual([]);
    expect(matchStarts(f.p2)).toHaveLength(1);
  });
});
