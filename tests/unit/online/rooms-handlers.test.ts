import { describe, expect, it } from "vitest";
import type { ClientMessage, ServerMessage } from "@/lib/sim/online";
import { MemoryOnlineStore } from "@/lib/sim/online";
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
  action: "create" | "join" | "resume" | "spectate",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

async function fixture() {
  const store = new MemoryOnlineStore({ now: () => 1_000 });
  const manager = new RoomManager({
    store,
    now: () => 1_000,
    onError: () => {},
    sweepIntervalMs: 0,
    actionTimeoutMs: 60_000,
    disconnectGraceMs: 10,
  });
  const p1 = new TestConnection("p1");
  await manager.handleMessage(p1, hello("create", { name: "Alice", seed: 7 }));
  const welcome = p1.messages.find((message) => message.type === "welcome");
  if (welcome?.type !== "welcome") throw new Error("missing welcome for p1");
  const code = welcome.roomCode;
  const p2 = new TestConnection("p2");
  await manager.handleMessage(p2, hello("join", { roomCode: code, name: "Bob" }));
  await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
  await manager.handleMessage(p2, { type: "ready", v: V, ready: true });
  return { manager, code, p1, p2 };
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

describe("RoomManager handler registry boundaries (#864)", () => {
  it("rejects queue as a not_allowed stub and rematch before the match ends without changing state", async () => {
    const { manager, p1, p2 } = await fixture();
    const beforeP1 = latestSeq(p1);
    const beforeP2 = latestSeq(p2);

    await manager.handleMessage(p1, { type: "queue", v: V, action: "join" });
    expect(p1.messages.at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
      message: "This action is not available yet",
    });
    await manager.handleMessage(p1, { type: "rematch", v: V });
    expect(p1.messages.at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
      message: "A rematch is only available after the match ends",
    });

    expect(latestSeq(p1)).toBe(beforeP1);
    expect(latestSeq(p2)).toBe(beforeP2);
  });

  it("accepts spectate hello as a read-only spectator", async () => {
    const { manager, code } = await fixture();
    const spectator = new TestConnection("spectator");
    await manager.handleMessage(spectator, hello("spectate", { roomCode: code }));
    const welcome = spectator.messages.find((message) => message.type === "welcome");
    expect(welcome).toMatchObject({ type: "welcome", role: "spectator", roomCode: code });
    expect(welcome?.type === "welcome" ? welcome.token : "unexpected").toBeUndefined();
  });

  it("arms action deadlines on match start through the timers extension", async () => {
    const { p1 } = await fixture();
    const start = p1.messages.find((message) => message.type === "matchStart");
    expect(start?.type).toBe("matchStart");
    if (start?.type === "matchStart") {
      expect(start.snapshot.clocks).toEqual({
        actionDeadlineAt: { p1: 61_000, p2: 61_000 },
        disconnectDeadlineAt: {},
      });
      expect(start.snapshot.view.status.kind).toBe("setup");
    }
  });
});
