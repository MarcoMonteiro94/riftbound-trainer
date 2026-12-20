import { describe, expect, it } from "vitest";
import type { Intent, IntentInput } from "@/lib/sim/engine";
import {
  MemoryOnlineStore,
  type ClientMessage,
  type MatchProgress,
  type MatchRecord,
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

type LatestWire = Pick<MatchSnapshot, "matchId" | "seq" | "view" | "legal">;

const V = 1 as const;

function hello(
  action: "create" | "join" | "resume" | "spectate",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

function latest(connection: TestConnection): LatestWire | null {
  let current: LatestWire | null = null;
  for (const message of connection.messages) {
    if (message.type === "welcome" && message.snapshot !== undefined) {
      current = fromSnapshot(message.snapshot);
    } else if (message.type === "matchStart") {
      current = fromSnapshot(message.snapshot);
    } else if (message.type === "state") {
      current = {
        matchId: message.matchId,
        seq: message.seq,
        view: message.view,
        legal: message.legal,
      };
    }
  }
  return current;
}

function fromSnapshot(snapshot: MatchSnapshot): LatestWire {
  return {
    matchId: snapshot.matchId,
    seq: snapshot.seq,
    view: snapshot.view,
    legal: snapshot.legal,
  };
}

function pickSetupIntent(legal: readonly IntentInput[]): IntentInput | null {
  const candidates = legal.filter((intent) => intent.type !== "concede");
  return (
    candidates.find((intent) => intent.type === "passPriority") ??
    candidates.find((intent) => intent.type === "passFocus") ??
    candidates.find((intent) => intent.type === "decide") ??
    candidates.find((intent) => intent.type === "mulligan" && intent.cardIds.length === 0) ??
    candidates.find((intent) => intent.type === "chooseTurnOrder" && intent.order === "first") ??
    candidates.find((intent) => intent.type === "chooseTurnOrder") ??
    candidates.find((intent) => intent.type === "startGame") ??
    candidates.find((intent) => intent.type === "chooseBattlefield") ??
    candidates.find((intent) => intent.type === "endTurn") ??
    null
  );
}

function isP1Main(current: LatestWire): boolean {
  return (
    current.view.status.kind === "playing" &&
    current.view.turn.phase === "main" &&
    current.view.turn.turnPlayer === "p1"
  );
}

async function sendIntent(
  manager: RoomManager,
  connection: TestConnection,
  current: LatestWire,
  intent: IntentInput,
  intentId: string,
): Promise<void> {
  await manager.handleMessage(connection, {
    type: "intent",
    v: V,
    intentId,
    expectedSeq: current.seq,
    intent,
  });
}

async function driveToP1Main(
  manager: RoomManager,
  p1: TestConnection,
  p2: TestConnection,
): Promise<LatestWire> {
  let counter = 0;
  for (let step = 0; step < 60; step += 1) {
    const p1State = latest(p1);
    if (p1State !== null && isP1Main(p1State)) return p1State;
    for (const [connection, state] of [
      [p1, p1State],
      [p2, latest(p2)],
    ] as const) {
      if (state === null) continue;
      const pick = pickSetupIntent(state.legal);
      if (pick === null) continue;
      await sendIntent(manager, connection, state, pick, `drive-${counter++}`);
      break;
    }
  }
  throw new Error("Setup did not reach the p1 main phase");
}

class FlakyStore extends MemoryOnlineStore {
  failNext: "throw" | "false" | null = null;
  driftDefsHash: string | null = null;
  failGetMatch = false;

  override async appendIntent(
    matchId: string,
    expectedSeq: number,
    intent: Intent,
    progress: MatchProgress & { readonly seq: number },
  ): Promise<boolean> {
    const mode = this.failNext;
    if (mode !== null) {
      this.failNext = null;
      if (mode === "throw") throw new Error("database unavailable");
      return false;
    }
    return super.appendIntent(matchId, expectedSeq, intent, progress);
  }

  override async getMatch(id: string): Promise<MatchRecord | null> {
    if (this.failGetMatch) throw new Error("database unavailable");
    const match = await super.getMatch(id);
    if (match !== null && this.driftDefsHash !== null) {
      return { ...match, defsHash: this.driftDefsHash };
    }
    return match;
  }
}

async function createRoom(
  manager: RoomManager,
  seed = 7,
): Promise<{ code: string; token1: string; p1: TestConnection }> {
  const p1 = new TestConnection("p1");
  await manager.handleMessage(p1, hello("create", { name: "Alice", seed }));
  const welcome = p1.messages.find((message) => message.type === "welcome");
  if (welcome?.type !== "welcome") throw new Error("missing welcome for p1");
  return { code: welcome.roomCode, token1: welcome.token!, p1 };
}

async function joinRoom(
  manager: RoomManager,
  code: string,
  name = "Bob",
): Promise<{ token2: string; p2: TestConnection }> {
  const p2 = new TestConnection("p2");
  await manager.handleMessage(p2, hello("join", { roomCode: code, name }));
  const welcome = p2.messages.find((message) => message.type === "welcome");
  if (welcome?.type !== "welcome") throw new Error("missing welcome for p2");
  return { token2: welcome.token!, p2 };
}

async function readyBoth(
  manager: RoomManager,
  p1: TestConnection,
  p2: TestConnection,
): Promise<void> {
  await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
  await manager.handleMessage(p2, { type: "ready", v: V, ready: true });
}

function lastRejected(connection: TestConnection) {
  return [...connection.messages].reverse().find((message) => message.type === "rejected");
}

describe("RoomManager persistence", () => {
  it("does not commit state or broadcast when appendIntent fails (storage_error)", async () => {
    const store = new FlakyStore({ now: () => 1_000 });
    const manager = new RoomManager({
      store,
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const { code, p1 } = await createRoom(manager);
    const { p2 } = await joinRoom(manager, code);
    await readyBoth(manager, p1, p2);
    await driveToP1Main(manager, p1, p2);
    const roomRecord = (await store.findRoomByCode(code))!;
    const matchId = roomRecord.currentMatchId!;
    const storedBefore = (await store.getMatch(matchId))!;

    const beforeP1 = latest(p1)!;
    const beforeP2 = latest(p2)!;
    const p2MessageCount = p2.messages.length;
    const activate = beforeP1.legal.find((intent) => intent.type === "activateRune")!;
    expect(activate).toBeDefined();

    // Thrown storage error: rejected with storage_error, no state change, no broadcast.
    store.failNext = "throw";
    await sendIntent(manager, p1, beforeP1, activate, "fail-throw");
    expect(lastRejected(p1)).toMatchObject({
      type: "rejected",
      intentId: "fail-throw",
      code: "storage_error",
      seq: beforeP1.seq,
    });
    expect(latest(p1)).toEqual(beforeP1);
    expect(latest(p2)).toEqual(beforeP2);
    expect(p1.messages.filter((message) => message.type === "state").at(-1)?.seq).toBe(
      beforeP1.seq,
    );
    expect(p2.messages).toHaveLength(p2MessageCount);
    expect(await store.getMatch(matchId)).toEqual(storedBefore);

    // Refused seq guard (false): same failure contract.
    store.failNext = "false";
    await sendIntent(manager, p1, beforeP1, activate, "fail-false");
    expect(lastRejected(p1)).toMatchObject({
      code: "storage_error",
      intentId: "fail-false",
      seq: beforeP1.seq,
    });
    expect(latest(p1)).toEqual(beforeP1);
    expect(latest(p2)).toEqual(beforeP2);
    expect(await store.getMatch(matchId)).toEqual(storedBefore);

    // The same action retried at the same seq applies once and commits to the store.
    await sendIntent(manager, p1, beforeP1, activate, "retry-ok");
    expect(latest(p1)?.seq).toBe(beforeP1.seq + 1);
    expect(latest(p2)?.seq).toBe(beforeP1.seq + 1);
    const after = (await store.getMatch(matchId))!;
    expect(after.seq).toBe(beforeP1.seq + 1);
    expect(after.intents).toHaveLength(beforeP1.seq + 1);
  });

  it("rehydrates room and match on a fresh RoomManager over the same store", async () => {
    const store = new MemoryOnlineStore({ now: () => 1_000 });
    const managerA = new RoomManager({
      store,
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const { code, token1, p1 } = await createRoom(managerA);
    const { token2, p2 } = await joinRoom(managerA, code);
    await readyBoth(managerA, p1, p2);
    await driveToP1Main(managerA, p1, p2);

    for (let i = 0; i < 2; i += 1) {
      const current = latest(p1)!;
      const rune = current.legal.find((intent) => intent.type === "activateRune")!;
      await sendIntent(managerA, p1, current, rune, `before-restart-${i}`);
    }
    const matchId = (await store.findRoomByCode(code))!.currentMatchId!;

    // Reference snapshots with the full redacted log, from a resume on the live manager.
    const ref1 = new TestConnection("ref-p1", "test-p1");
    await managerA.handleMessage(ref1, hello("resume", { roomCode: code, token: token1 }));
    const ref2 = new TestConnection("ref-p2", "test-p2");
    await managerA.handleMessage(ref2, hello("resume", { roomCode: code, token: token2 }));
    const welcomeRef1 = ref1.messages.find((message) => message.type === "welcome");
    const welcomeRef2 = ref2.messages.find((message) => message.type === "welcome");
    if (welcomeRef1?.type !== "welcome" || welcomeRef2?.type !== "welcome") {
      throw new Error("missing reference snapshots");
    }
    const snapshotRef1 = welcomeRef1.snapshot!;
    const snapshotRef2 = welcomeRef2.snapshot!;
    expect(snapshotRef1.seq).toBeGreaterThan(0);
    expect(snapshotRef1.log).toHaveLength(snapshotRef1.seq);

    // A brand new manager (process restart over the same persisted store) resumes by token.
    const managerB = new RoomManager({
      store,
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const resumed1 = new TestConnection("b-p1", "test-p1");
    await managerB.handleMessage(resumed1, hello("resume", { roomCode: code, token: token1 }));
    const welcome1 = resumed1.messages.find((message) => message.type === "welcome");
    if (welcome1?.type !== "welcome") throw new Error("missing welcome for resumed p1");
    const snapshot1 = welcome1.snapshot!;
    expect(snapshot1.matchId).toBe(matchId);
    expect(snapshot1.seq).toBe(snapshotRef1.seq);
    expect(snapshot1.view).toEqual(snapshotRef1.view);
    expect(snapshot1.legal).toEqual(snapshotRef1.legal);
    expect(snapshot1.log).toEqual(snapshotRef1.log);
    expect(Object.keys(snapshot1.defs).sort()).toEqual(Object.keys(snapshotRef1.defs).sort());
    expect(welcome1.room.seed).toBe(7);
    expect(welcome1.room.matchId).toBe(matchId);
    expect(welcome1.room.seats.p1?.deck?.legend).toBe("Annie - Dark Child");

    const resumed2 = new TestConnection("b-p2", "test-p2");
    await managerB.handleMessage(resumed2, hello("resume", { roomCode: code, token: token2 }));
    const welcome2 = resumed2.messages.find((message) => message.type === "welcome");
    if (welcome2?.type !== "welcome") throw new Error("missing welcome for resumed p2");
    const snapshot2 = welcome2.snapshot!;
    expect(snapshot2.seq).toBe(snapshotRef2.seq);
    expect(snapshot2.view).toEqual(snapshotRef2.view);
    expect(snapshot2.legal).toEqual(snapshotRef2.legal);
    expect(snapshot2.log).toEqual(snapshotRef2.log);

    // The match continues on the rehydrated manager with the same seq/hash lineage.
    const current = latest(resumed1)!;
    const rune = current.legal.find((intent) => intent.type === "activateRune")!;
    await sendIntent(managerB, resumed1, current, rune, "after-restart");
    expect(latest(resumed1)?.seq).toBe(current.seq + 1);
    expect(latest(resumed2)?.seq).toBe(current.seq + 1);
    expect((await store.getMatch(matchId))!.seq).toBe(current.seq + 1);
  });

  it("rejects resume with replay_drift when stored hashes do not match the replay", async () => {
    const store = new FlakyStore({ now: () => 1_000 });
    const managerA = new RoomManager({
      store,
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const { code, token1, p1 } = await createRoom(managerA);
    const { p2 } = await joinRoom(managerA, code);
    await readyBoth(managerA, p1, p2);
    await driveToP1Main(managerA, p1, p2);

    store.driftDefsHash = "tampered-defs-hash";
    const managerB = new RoomManager({
      store,
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const bad = new TestConnection("drift", "test-p1");
    await managerB.handleMessage(bad, hello("resume", { roomCode: code, token: token1 }));
    expect(bad.messages.at(-1)).toMatchObject({ type: "error", code: "replay_drift" });
    expect(bad.messages.some((message) => message.type === "welcome")).toBe(false);

    // Storage failure while reading the match also refuses resume explicitly.
    store.driftDefsHash = null;
    store.failGetMatch = true;
    const managerC = new RoomManager({
      store,
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const broken = new TestConnection("broken", "test-p1");
    await managerC.handleMessage(broken, hello("resume", { roomCode: code, token: token1 }));
    expect(broken.messages.at(-1)).toMatchObject({ type: "error", code: "storage_error" });
    expect(broken.messages.some((message) => message.type === "welcome")).toBe(false);
  });

  it("retries a colliding room code until the store accepts a unique one", async () => {
    const store = new MemoryOnlineStore({ now: () => 1_000 });
    const first = new RoomManager({
      store,
      now: () => 1_000,
      newCode: () => "AAAAAAAA",
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const created = await createRoom(first);
    expect(created.code).toBe("AAAAAAAA");

    let attempt = 0;
    const second = new RoomManager({
      store,
      now: () => 1_000,
      newCode: () => (attempt++ === 0 ? "AAAAAAAA" : "BBBBBBBB"),
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const p1 = new TestConnection("retry-p1");
    await second.handleMessage(p1, hello("create", { name: "Dana", seed: 7 }));
    const welcome = p1.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type === "welcome") expect(welcome.roomCode).toBe("BBBBBBBB");
    expect(attempt).toBe(2);
  });

  it("expires rooms past TTL and removes their matches", async () => {
    let now = 1_000;
    const store = new MemoryOnlineStore({ now: () => now, roomTtlMs: 500 });
    const manager = new RoomManager({
      store,
      now: () => now,
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const { code, token1, p1 } = await createRoom(manager);
    const { p2 } = await joinRoom(manager, code);
    await readyBoth(manager, p1, p2);
    const matchId = (await store.findRoomByCode(code))!.currentMatchId!;
    expect(await store.getMatch(matchId)).not.toBeNull();

    now = 2_000;
    const late = new TestConnection("late", "test-p1");
    await manager.handleMessage(late, hello("resume", { roomCode: code, token: token1 }));
    expect(late.messages.at(-1)).toMatchObject({ type: "error", code: "room_not_found" });
    expect(await store.findRoomByCode(code)).toBeNull();
    expect(await store.getMatch(matchId)).toBeNull();
  });
});
