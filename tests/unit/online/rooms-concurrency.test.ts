import { describe, expect, it } from "vitest";
import {
  MemoryOnlineStore,
  type ClientMessage,
  type MatchProgress,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import type { Intent, IntentInput } from "@/lib/sim/engine";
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
  action: "create" | "join",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

function latestSeq(connection: TestConnection): number | null {
  let seq: number | null = null;
  for (const message of connection.messages) {
    if (message.type === "matchStart") seq = message.snapshot.seq;
    if (message.type === "state") seq = message.seq;
    if (message.type === "welcome" && message.snapshot !== undefined) seq = message.snapshot.seq;
  }
  return seq;
}

function snapshotOf(connection: TestConnection): MatchSnapshot {
  for (let index = connection.messages.length - 1; index >= 0; index -= 1) {
    const message = connection.messages[index]!;
    if (message.type === "matchStart") return message.snapshot;
    if (message.type === "welcome" && message.snapshot !== undefined) return message.snapshot;
  }
  throw new Error("missing snapshot");
}

class GatedStore extends MemoryOnlineStore {
  blockedMatchId: string | null = null;
  private enterGate: (() => void) | null = null;
  private gatePromise: Promise<void> | null = null;

  blockNextAppendFor(matchId: string): { readonly entered: Promise<void>; release: () => void } {
    this.blockedMatchId = matchId;
    const entered = new Promise<void>((resolve) => {
      this.enterGate = resolve;
    });
    let release!: () => void;
    this.gatePromise = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { entered, release };
  }

  override async appendIntent(
    matchId: string,
    expectedSeq: number,
    intent: Intent,
    progress: MatchProgress & { readonly seq: number },
  ): Promise<boolean> {
    if (matchId === this.blockedMatchId && this.gatePromise !== null) {
      this.blockedMatchId = null;
      this.enterGate?.();
      const gate = this.gatePromise;
      this.gatePromise = null;
      await gate;
    }
    return super.appendIntent(matchId, expectedSeq, intent, progress);
  }
}

async function startedRoom(
  manager: RoomManager,
  name: string,
  seed: number,
): Promise<{
  readonly code: string;
  readonly matchId: string;
  readonly p1: TestConnection;
  readonly p2: TestConnection;
}> {
  const p1 = new TestConnection(`${name}-p1`);
  await manager.handleMessage(p1, hello("create", { name: "Alice", seed }));
  const welcome = p1.messages.find((message) => message.type === "welcome");
  if (welcome?.type !== "welcome") throw new Error("missing p1 welcome");
  const p2 = new TestConnection(`${name}-p2`);
  await manager.handleMessage(p2, hello("join", { roomCode: welcome.roomCode, name: "Bob" }));
  await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
  await manager.handleMessage(p2, { type: "ready", v: V, ready: true });
  return {
    code: welcome.roomCode,
    matchId: snapshotOf(p1).matchId,
    p1,
    p2,
  };
}

function firstIntent(connection: TestConnection): {
  readonly expectedSeq: number;
  readonly intent: IntentInput;
} {
  const snapshot = snapshotOf(connection);
  const intent = snapshot.legal.find((candidate) => candidate.type === "chooseBattlefield");
  if (intent === undefined) throw new Error("missing chooseBattlefield intent");
  return { expectedSeq: snapshot.seq, intent };
}

describe("RoomManager per-room queues (#945)", () => {
  it("yields to the event loop between queued tasks so I/O timers still run", async () => {
    const manager = new RoomManager({
      store: new MemoryOnlineStore({ now: () => 1_000 }),
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
    });
    let timerRan = false;
    let timerRanBeforeLastTask = false;
    setTimeout(() => {
      timerRan = true;
    }, 0);
    const tasks = Array.from({ length: 20 }, (_, index) =>
      manager.runtime.enqueue(async () => {
        await Promise.resolve();
        if (index === 19) timerRanBeforeLastTask = timerRan;
      }),
    );
    await Promise.all(tasks);
    expect(timerRanBeforeLastTask).toBe(true);
  });

  it("does not block one room's intent behind a slow store write in another room", async () => {
    const store = new GatedStore({ now: () => 1_000 });
    const manager = new RoomManager({
      store,
      now: () => 1_000,
      onError: () => {},
      sweepIntervalMs: 0,
    });
    const slow = await startedRoom(manager, "slow", 7);
    const fast = await startedRoom(manager, "fast", 8);

    const gate = store.blockNextAppendFor(slow.matchId);
    const slowPick = firstIntent(slow.p1);
    const slowPromise = manager.handleMessage(slow.p1, {
      type: "intent",
      v: V,
      intentId: "slow-1",
      expectedSeq: slowPick.expectedSeq,
      intent: slowPick.intent,
    });
    await gate.entered;

    const fastPick = firstIntent(fast.p1);
    const fastPromise = manager.handleMessage(fast.p1, {
      type: "intent",
      v: V,
      intentId: "fast-1",
      expectedSeq: fastPick.expectedSeq,
      intent: fastPick.intent,
    });
    const outcome = await Promise.race([
      fastPromise.then(() => "resolved"),
      new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), 500)),
    ]);

    gate.release();
    await Promise.all([slowPromise, fastPromise]);

    expect(outcome).toBe("resolved");
    expect(latestSeq(fast.p1)).toBe(1);
    expect(latestSeq(fast.p2)).toBe(1);
    expect(latestSeq(slow.p1)).toBe(1);
    expect(latestSeq(slow.p2)).toBe(1);
  });
});
