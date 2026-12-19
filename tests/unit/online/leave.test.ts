import { describe, expect, it } from "vitest";
import type { ClientMessage, ServerMessage } from "@/lib/sim/online";
import { MemoryOnlineStore } from "@/lib/sim/online";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";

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

const V = 1 as const;

function hello(
  action: "create" | "join" | "resume" | "spectate",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

async function playingFixture() {
  const store = new MemoryOnlineStore({ now: () => 1_000 });
  const manager = new RoomManager({
    store,
    now: () => 1_000,
    onError: () => {},
    sweepIntervalMs: 0,
  });
  const p1 = new TestConnection("p1");
  await manager.handleMessage(p1, hello("create", { name: "Alice", seed: 7 }));
  const p1Welcome = p1.messages.find((message) => message.type === "welcome");
  if (p1Welcome?.type !== "welcome") throw new Error("missing welcome for p1");
  const code = p1Welcome.roomCode;
  const tokenP1 = p1Welcome.token!;
  const p2 = new TestConnection("p2");
  await manager.handleMessage(p2, hello("join", { roomCode: code, name: "Bob" }));
  await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
  await manager.handleMessage(p2, { type: "ready", v: V, ready: true });
  const start = p1.messages.find((message) => message.type === "matchStart");
  if (start?.type !== "matchStart") throw new Error("missing matchStart for p1");
  return { store, manager, code, p1, p2, tokenP1, matchId: start.snapshot.matchId };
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

describe("online leave handler (#874)", () => {
  it("removes the connection and presence without erasing the token; resume still works", async () => {
    const { store, manager, code, p1, p2, tokenP1, matchId } = await playingFixture();
    const storeBefore = await store.findRoomByCode(code);

    await manager.handleMessage(p1, { type: "leave", v: V });

    expect(p1.closed.length).toBeGreaterThan(0);
    const presence = lastMessage(p2, "presence");
    expect(presence.presence.seats.p1).toEqual({ connected: false, name: "Alice" });
    expect(presence.presence.seats.p2).toEqual({ connected: true, name: "Bob" });
    const room = lastMessage(p2, "room");
    expect(room.room.seats.p1).toMatchObject({ name: "Alice", connected: false });
    expect(room.room.seats.p2).toMatchObject({ name: "Bob", connected: true });
    expect(room.room.status).toBe("playing");
    // The seat token hash and record are untouched by leave.
    const storeAfter = await store.findRoomByCode(code);
    expect(storeAfter?.seats).toEqual(storeBefore?.seats);

    // The token still resumes the same seat and snapshot.
    const resumed = new TestConnection("p1-resumed");
    await manager.handleMessage(resumed, hello("resume", { roomCode: code, token: tokenP1 }));
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type !== "welcome") return;
    expect(welcome.seat).toBe("p1");
    expect(welcome.role).toBe("player");
    expect(welcome.token).toBe(tokenP1);
    expect(welcome.snapshot?.matchId).toBe(matchId);
    expect(welcome.snapshot?.view.status).toEqual({ kind: "setup" });
    expect(welcome.snapshot?.presence.seats.p1).toEqual({ connected: true, name: "Alice" });
    expect(lastMessage(p2, "presence").presence.seats.p1.connected).toBe(true);
  });

  it("rejects leave from a connection that is not bound to a room", async () => {
    const { manager, p1, p2 } = await playingFixture();
    const stray = new TestConnection("stray");

    await manager.handleMessage(stray, { type: "leave", v: V });

    expect(stray.messages.at(-1)).toMatchObject({
      type: "error",
      code: "unauthorized",
      message: "Join or resume a room first",
    });
    expect(stray.closed).toEqual([]);
    expect(p1.closed).toEqual([]);
    expect(p2.closed).toEqual([]);

    // A connection that already left is no longer bound either.
    await manager.handleMessage(p1, { type: "leave", v: V });
    await manager.handleMessage(p1, { type: "leave", v: V });
    expect(p1.messages.at(-1)).toMatchObject({ type: "error", code: "unauthorized" });
  });

  it("conceding finishes the match through the normal path with persisted result and redacted log", async () => {
    const { store, manager, code, p1, p2, tokenP1, matchId } = await playingFixture();

    await manager.handleMessage(p1, {
      type: "intent",
      v: V,
      intentId: "concede-1",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });

    for (const connection of [p1, p2]) {
      const state = lastMessage(connection, "state");
      expect(state.seq).toBe(1);
      expect(state.view.status).toEqual({ kind: "finished", winner: "p2", reason: "concede" });
      expect(state.legal).toEqual([]);
      expect(Object.keys(state.entry.intent).sort()).toEqual(["seat", "type"]);
      expect(state.entry.intent).toEqual({ type: "concede", seat: "p1" });
      expect(state.entry.events).toContainEqual({
        kind: "gameEnded",
        winner: "p2",
        reason: "concede",
      });
      expect(JSON.stringify(state.entry)).not.toContain("__hidden__");
    }
    expect(lastMessage(p2, "room").room.status).toBe("finished");

    const record = await store.findRoomByCode(code);
    expect(record?.currentMatchId).toBe(matchId);
    const match = await store.getMatch(matchId);
    expect(match).toMatchObject({
      seq: 1,
      status: "finished",
      result: { winner: "p2", reason: "concede" },
    });
    expect(match?.finalHash).toBeTruthy();
    expect(match?.intents.at(-1)).toMatchObject({ type: "concede", seat: "p1" });

    // The full log of a resumed snapshot is redacted to {type, seat} intents.
    const resumed = new TestConnection("p1-resumed");
    await manager.handleMessage(resumed, hello("resume", { roomCode: code, token: tokenP1 }));
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    if (welcome?.type !== "welcome" || welcome.snapshot === undefined) {
      throw new Error("missing resumed snapshot");
    }
    expect(welcome.snapshot.legal).toEqual([]);
    expect(welcome.snapshot.log).toHaveLength(1);
    for (const entry of welcome.snapshot.log) {
      expect(Object.keys(entry.intent).sort()).toEqual(["seat", "type"]);
      expect(entry.intent).toEqual({ type: "concede", seat: "p1" });
      expect(JSON.stringify(entry)).not.toContain("__hidden__");
    }
  });
});
