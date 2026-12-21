import { describe, expect, it } from "vitest";
import {
  MemoryOnlineStore,
  type ClientMessage,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";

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

const V = 1 as const;

function hello(
  action: "create" | "join" | "resume",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

function latestSnapshot(connection: TestConnection): MatchSnapshot {
  for (let index = connection.messages.length - 1; index >= 0; index -= 1) {
    const message = connection.messages[index]!;
    if (message.type === "matchStart") return message.snapshot;
    if (message.type === "welcome" && message.snapshot !== undefined) return message.snapshot;
  }
  throw new Error("missing snapshot");
}

interface Fixture {
  readonly store: MemoryOnlineStore;
  readonly manager: RoomManager;
  readonly code: string;
  readonly matchId: string;
  readonly token1: string;
  readonly token2: string;
  readonly p1: TestConnection;
  readonly p2: TestConnection;
}

async function fixture(options: {
  readonly now: () => number;
  readonly roomTtlMs?: number;
  readonly finishedRoomTtlMs?: number;
  readonly abandonedRoomTtlMs?: number;
  readonly practice?: boolean;
}): Promise<Fixture> {
  const store = new MemoryOnlineStore({ now: options.now });
  const manager = new RoomManager({
    store,
    now: options.now,
    onError: () => {},
    sweepIntervalMs: 0,
    schedule: () => ({ cancel() {} }),
    ...(options.roomTtlMs === undefined ? {} : { roomTtlMs: options.roomTtlMs }),
    ...(options.finishedRoomTtlMs === undefined
      ? {}
      : { finishedRoomTtlMs: options.finishedRoomTtlMs }),
    ...(options.abandonedRoomTtlMs === undefined
      ? {}
      : { abandonedRoomTtlMs: options.abandonedRoomTtlMs }),
  });
  const p1 = new TestConnection("p1");
  await manager.handleMessage(
    p1,
    hello("create", { name: "Alice", seed: 7, ...(options.practice ? { practice: true } : {}) }),
  );
  const welcome1 = p1.messages.find((message) => message.type === "welcome");
  if (welcome1?.type !== "welcome") throw new Error("missing welcome for p1");
  const p2 = new TestConnection("p2");
  await manager.handleMessage(p2, hello("join", { roomCode: welcome1.roomCode, name: "Bob" }));
  const welcome2 = p2.messages.find((message) => message.type === "welcome");
  if (welcome2?.type !== "welcome") throw new Error("missing welcome for p2");
  await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
  await manager.handleMessage(p2, { type: "ready", v: V, ready: true });
  const matchId = latestSnapshot(p1).matchId;
  return {
    store,
    manager,
    code: welcome1.roomCode,
    matchId,
    token1: welcome1.token!,
    token2: welcome2.token!,
    p1,
    p2,
  };
}

async function concede(f: Fixture): Promise<void> {
  const snapshot = latestSnapshot(f.p1);
  await f.manager.handleMessage(f.p1, {
    type: "intent",
    v: V,
    intentId: "concede-1",
    expectedSeq: snapshot.seq,
    intent: { type: "concede", seat: "p1" },
  });
}

async function resume(
  manager: RoomManager,
  f: Pick<Fixture, "code" | "token1">,
  id = "resume",
): Promise<TestConnection> {
  const connection = new TestConnection(id, "test-p1");
  await manager.handleMessage(connection, hello("resume", { roomCode: f.code, token: f.token1 }));
  return connection;
}

async function resumeSeat(
  manager: RoomManager,
  f: Pick<Fixture, "code" | "token2">,
  id = "resume-p2",
): Promise<TestConnection> {
  const connection = new TestConnection(id, "test-p2");
  await manager.handleMessage(connection, hello("resume", { roomCode: f.code, token: f.token2 }));
  return connection;
}

function matchStarts(connection: TestConnection) {
  return connection.messages.filter(
    (message): message is Extract<ServerMessage, { type: "matchStart" }> =>
      message.type === "matchStart",
  );
}

describe("online room retention and cleanup (#946)", () => {
  it("shortens the finished room TTL and releases it from memory once empty, keeping token resume until the sweep", async () => {
    let now = 1_000;
    const f = await fixture({
      now: () => now,
      finishedRoomTtlMs: 5_000,
      abandonedRoomTtlMs: 2_000,
      roomTtlMs: 100_000,
    });
    await concede(f);
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(true);
    // Both seats connected after the result: the room keeps its active TTL.
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBe(101_000);

    await f.manager.handleDisconnect(f.p1);
    await f.manager.handleDisconnect(f.p2);
    await f.manager.drain();
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(false);
    // Once the last seat leaves, the finished room gets the short TTL.
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBe(6_000);

    // The persisted room and match still allow token resume inside the short TTL.
    now = 4_000;
    const resumed = await resume(f.manager, f);
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type !== "welcome") return;
    expect(welcome.snapshot?.matchId).toBe(f.matchId);
    expect(welcome.snapshot?.view.status).toMatchObject({ kind: "finished" });
    await f.manager.handleDisconnect(resumed);
    await f.manager.drain();
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(false);
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBe(9_000);

    now = 8_999;
    await f.manager.sweepExpired();
    expect(await f.store.findRoomByCode(f.code)).not.toBeNull();

    now = 9_001;
    await f.manager.sweepExpired();
    expect(await f.store.findRoomByCode(f.code)).toBeNull();
    expect(await f.store.getMatch(f.matchId)).toBeNull();
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(false);
  });

  it("keeps a finished room alive past the finished TTL while both seats stay connected and accepts the rematch (#1171)", async () => {
    let now = 1_000;
    const f = await fixture({
      now: () => now,
      finishedRoomTtlMs: 5_000,
      roomTtlMs: 100_000,
    });
    await concede(f);
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBe(101_000);

    // Stay on the result screen well past the short finished TTL: the sweep must not drop the room.
    now = 20_000;
    await f.manager.sweepExpired();
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(true);
    expect(await f.store.findRoomByCode(f.code)).not.toBeNull();
    expect(await f.store.getMatch(f.matchId)).not.toBeNull();
    expect(f.p1.messages.some((message) => message.type === "error")).toBe(false);

    await f.manager.handleMessage(f.p1, { type: "rematch", v: V });
    await f.manager.handleMessage(f.p2, { type: "rematch", v: V });
    const freshStart = matchStarts(f.p1).at(-1);
    expect(freshStart).toBeDefined();
    expect(freshStart!.snapshot.matchId).not.toBe(f.matchId);
    expect(freshStart!.snapshot.seq).toBe(0);
    expect(freshStart!.snapshot.view.status.kind).toBe("setup");
    const freshRoom = f.p1.messages
      .filter(
        (message): message is Extract<ServerMessage, { type: "room" }> => message.type === "room",
      )
      .at(-1)!.room;
    expect(freshRoom.seed).toBeDefined();
    expect(freshRoom.seed).not.toBe(7);
    expect(f.p1.messages.some((message) => message.type === "error")).toBe(false);
    expect(matchStarts(f.p2).at(-1)?.snapshot.matchId).toBe(freshStart!.snapshot.matchId);
    const record = await f.store.findRoomByCode(f.code);
    expect(record?.currentMatchId).toBe(freshStart!.snapshot.matchId);
    expect(record?.expiresAt).toBe(120_000);
    expect(f.manager.runtime.roomsByCode.get(f.code)?.status).toBe("playing");
  });

  it("keeps a finished practice room alive past the finished TTL while both seats stay connected (#1171)", async () => {
    let now = 1_000;
    const f = await fixture({
      now: () => now,
      finishedRoomTtlMs: 5_000,
      roomTtlMs: 100_000,
      practice: true,
    });
    await concede(f);
    now = 20_000;
    await f.manager.sweepExpired();
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(true);

    await f.manager.handleMessage(f.p1, { type: "rematch", v: V });
    await f.manager.handleMessage(f.p2, { type: "rematch", v: V });
    const freshStart = matchStarts(f.p1).at(-1);
    expect(freshStart).toBeDefined();
    expect(freshStart!.snapshot.view.status.kind).toBe("setup");
    const freshRoom = f.p1.messages
      .filter(
        (message): message is Extract<ServerMessage, { type: "room" }> => message.type === "room",
      )
      .at(-1)!.room;
    expect(freshRoom.practice).toBe(true);
    expect(freshRoom.seed).not.toBe(7);
    expect(f.p1.messages.some((message) => message.type === "error")).toBe(false);
  });

  it("shortens a finished room TTL when a seat disconnects and restores it when both seats reconnect", async () => {
    let now = 1_000;
    const f = await fixture({
      now: () => now,
      finishedRoomTtlMs: 5_000,
      roomTtlMs: 100_000,
    });
    await concede(f);
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBe(101_000);

    await f.manager.handleDisconnect(f.p2);
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(true);
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBe(6_000);

    now = 4_000;
    const resumed = await resumeSeat(f.manager, f);
    expect(resumed.messages.find((message) => message.type === "welcome")).toMatchObject({
      type: "welcome",
      seat: "p2",
    });
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBe(104_000);

    now = 20_000;
    await f.manager.sweepExpired();
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(true);
    expect(await f.store.findRoomByCode(f.code)).not.toBeNull();
  });

  it("keeps a rematch possible after the result and restores an active TTL for the new match", async () => {
    const now = 1_000;
    const f = await fixture({
      now: () => now,
      finishedRoomTtlMs: 5_000,
      roomTtlMs: 100_000,
    });
    await concede(f);
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBe(101_000);

    await f.manager.handleMessage(f.p1, { type: "rematch", v: V });
    await f.manager.handleMessage(f.p2, { type: "rematch", v: V });
    const freshStart = f.p1.messages
      .filter(
        (message): message is Extract<ServerMessage, { type: "matchStart" }> =>
          message.type === "matchStart",
      )
      .at(-1);
    expect(freshStart).toBeDefined();
    const record = await f.store.findRoomByCode(f.code);
    expect(record?.currentMatchId).toBe(freshStart!.snapshot.matchId);
    expect(record?.currentMatchId).not.toBe(f.matchId);
    expect(record?.expiresAt).toBe(101_000);
    expect(f.manager.runtime.roomsByCode.get(f.code)?.status).toBe("playing");
  });

  it("releases an abandoned room when both seats leave, keeps resume inside the abandoned TTL, then sweeps it", async () => {
    let now = 1_000;
    const f = await fixture({
      now: () => now,
      finishedRoomTtlMs: 5_000,
      abandonedRoomTtlMs: 2_000,
    });
    const seqBefore = latestSnapshot(f.p1).seq;

    await f.manager.handleMessage(f.p1, { type: "leave", v: V });
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(true);
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBeGreaterThan(1_000 + 2_000);

    await f.manager.handleMessage(f.p2, { type: "leave", v: V });
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(false);
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBe(3_000);

    // Token resume inside the abandoned TTL rehydrates the room from the store.
    now = 2_000;
    const resumed = await resume(f.manager, f);
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type !== "welcome") return;
    expect(welcome.snapshot?.matchId).toBe(f.matchId);
    expect(welcome.snapshot?.seq).toBe(seqBefore);
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(true);

    // Disconnect and let the abbreviated TTL pass: the sweep removes room and match.
    await f.manager.handleDisconnect(resumed);
    await f.manager.drain();
    now = 5_000;
    await f.manager.sweepExpired();
    expect(await f.store.findRoomByCode(f.code)).toBeNull();
    expect(await f.store.getMatch(f.matchId)).toBeNull();
  });

  it("keeps the lobby seed across a disconnect/resume inside the short TTL and restores its expiry", async () => {
    const now = 1_000;
    const store = new MemoryOnlineStore({ now: () => now });
    const manager = new RoomManager({
      store,
      now: () => now,
      onError: () => {},
      sweepIntervalMs: 0,
      schedule: () => ({ cancel() {} }),
      abandonedRoomTtlMs: 2_000,
      roomTtlMs: 50_000,
    });
    const p1 = new TestConnection("hub-p1");
    await manager.handleMessage(p1, hello("create", { name: "Alice", seed: 7 }));
    const welcome = p1.messages.find((message) => message.type === "welcome");
    if (welcome?.type !== "welcome") throw new Error("missing welcome for p1");
    const code = welcome.roomCode;
    const token = welcome.token!;

    // The hub disposes its create socket after welcome; the room page then resumes.
    await manager.handleDisconnect(p1);
    await manager.drain();
    expect((await store.findRoomByCode(code))?.expiresAt).toBe(3_000);

    const resumed = new TestConnection("room-p1", "test-hub-p1");
    await manager.handleMessage(resumed, hello("resume", { roomCode: code, token }));
    const resumedWelcome = resumed.messages.find((message) => message.type === "welcome");
    expect(resumedWelcome?.type).toBe("welcome");
    if (resumedWelcome?.type !== "welcome") return;
    expect(resumedWelcome.room.seed).toBe(7);
    expect((await store.findRoomByCode(code))?.expiresAt).toBe(51_000);
    expect(manager.runtime.roomsByCode.has(code)).toBe(true);
  });

  it("treats both seats disappearing without spectators as abandoned and keeps token resume inside the TTL", async () => {
    let now = 1_000;
    const f = await fixture({ now: () => now, abandonedRoomTtlMs: 2_000 });
    await f.manager.handleDisconnect(f.p1);
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(true);
    await f.manager.handleDisconnect(f.p2);
    await f.manager.drain();

    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(false);
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBe(3_000);

    now = 2_000;
    const resumed = await resume(f.manager, f);
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type !== "welcome") return;
    expect(welcome.snapshot?.matchId).toBe(f.matchId);
    expect(welcome.snapshot?.view.status.kind).toBe("setup");

    await f.manager.handleDisconnect(resumed);
    await f.manager.drain();
    now = 4_000;
    await f.manager.sweepExpired();
    expect(await f.store.findRoomByCode(f.code)).toBeNull();
    expect(await f.store.getMatch(f.matchId)).toBeNull();
  });

  it("restores the active TTL when a seat resumes a playing room dropped by an idle disconnect", async () => {
    let now = 1_000;
    const f = await fixture({
      now: () => now,
      abandonedRoomTtlMs: 2_000,
      roomTtlMs: 100_000,
    });
    await f.manager.handleDisconnect(f.p1);
    await f.manager.handleDisconnect(f.p2);
    await f.manager.drain();
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(false);
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBe(3_000);

    // Quick match navigates from the queue to the room page, reopening both seats.
    now = 2_000;
    const resumed = await resume(f.manager, f);
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    expect((await f.store.findRoomByCode(f.code))?.expiresAt).toBe(102_000);

    // The match continues well past the old abandoned deadline without losing the room.
    now = 50_000;
    await f.manager.sweepExpired();
    expect(await f.store.findRoomByCode(f.code)).not.toBeNull();
    expect(f.manager.runtime.roomsByCode.has(f.code)).toBe(true);
  });

  it("keeps many finished rooms out of memory and bounds the store sweep", async () => {
    let now = 10_000;
    const store = new MemoryOnlineStore({ now: () => now });
    const manager = new RoomManager({
      store,
      now: () => now,
      onError: () => {},
      sweepIntervalMs: 0,
      schedule: () => ({ cancel() {} }),
      finishedRoomTtlMs: 1_000,
    });
    const rooms = 12;
    for (let index = 0; index < rooms; index += 1) {
      const p1 = new TestConnection(`p1-${index}`);
      await manager.handleMessage(
        p1,
        hello("create", { name: `Alice ${index}`, seed: 100 + index }),
      );
      const welcome = p1.messages.find((message) => message.type === "welcome");
      if (welcome?.type !== "welcome") throw new Error("missing welcome");
      const p2 = new TestConnection(`p2-${index}`);
      await manager.handleMessage(
        p2,
        hello("join", { roomCode: welcome.roomCode, name: `Bob ${index}` }),
      );
      await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
      await manager.handleMessage(p2, { type: "ready", v: V, ready: true });
      const snapshot = latestSnapshot(p1);
      await manager.handleMessage(p1, {
        type: "intent",
        v: V,
        intentId: `concede-${index}`,
        expectedSeq: snapshot.seq,
        intent: { type: "concede", seat: "p1" },
      });
      await manager.handleDisconnect(p1);
      await manager.handleDisconnect(p2);
      await manager.drain();
    }
    expect(manager.runtime.roomsByCode.size).toBe(0);
    expect(manager.runtime.clients.size).toBe(0);

    now = 12_001;
    const removed = await store.sweep(now);
    expect(removed).toBe(rooms);
    await manager.sweepExpired();
    expect(manager.runtime.roomsByCode.size).toBe(0);
  });
});
