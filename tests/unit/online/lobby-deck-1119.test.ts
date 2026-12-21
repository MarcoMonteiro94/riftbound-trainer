import { describe, expect, it } from "vitest";
import { MemoryOnlineStore, type ClientMessage, type ServerMessage } from "@/lib/sim/online";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";

class TestConnection implements RoomConnection {
  readonly accountId: string;
  readonly id: string;
  readonly messages: ServerMessage[] = [];

  constructor(id: string, accountId = `test-${id}`) {
    this.id = id;
    this.accountId = accountId;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(): void {}
}

const V = 1 as const;
type Hello = Extract<ClientMessage, { type: "hello" }>;

function hello(
  action: Hello["action"],
  extra: Partial<Omit<Hello, "type" | "v" | "action">> = {},
): Hello {
  return { type: "hello", v: V, action, ...extra };
}

function managerOver(store: MemoryOnlineStore): RoomManager {
  return new RoomManager({ store, now: () => 1_000, onError: () => {}, sweepIntervalMs: 0 });
}

function welcomeOf(connection: TestConnection) {
  const welcome = connection.messages.find((message) => message.type === "welcome");
  if (welcome?.type !== "welcome") throw new Error("missing welcome");
  return welcome;
}

describe("online lobby deck persistence (#1119)", () => {
  it("keeps the chosen deck after reload and room rehydration and starts with it", async () => {
    const store = new MemoryOnlineStore({ now: () => 1_000 });
    const managerA = managerOver(store);
    const p1 = new TestConnection("p1");
    await managerA.handleMessage(
      p1,
      hello("create", { name: "Ana", seed: 7, deck: { kind: "starter", id: "garen" } }),
    );
    const code = welcomeOf(p1).roomCode;
    const token1 = welcomeOf(p1).token!;
    const p2 = new TestConnection("p2");
    await managerA.handleMessage(
      p2,
      hello("join", { roomCode: code, name: "Bia", deck: { kind: "starter", id: "annie" } }),
    );
    const token2 = welcomeOf(p2).token!;

    // Reload of the room page: resume by token without resending a deck.
    const reloaded = new TestConnection("p1-reload", "test-p1");
    await managerA.handleMessage(reloaded, hello("resume", { roomCode: code, token: token1 }));
    expect(welcomeOf(reloaded).room.seats.p1?.deck?.name).toBe("Garen – Might of Demacia");

    // Process restart: a fresh RoomManager rehydrates the lobby decks from the store.
    const managerB = managerOver(store);
    const resumed1 = new TestConnection("p1-restart", "test-p1");
    await managerB.handleMessage(resumed1, hello("resume", { roomCode: code, token: token1 }));
    expect(welcomeOf(resumed1).room.seats.p1?.deck).toEqual({
      name: "Garen – Might of Demacia",
      legend: "Garen - Might of Demacia",
      champion: "Garen - Commander",
    });
    expect(welcomeOf(resumed1).room.seats.p2?.deck?.name).toBe("Annie – Dark Child");

    const resumed2 = new TestConnection("p2-restart", "test-p2");
    await managerB.handleMessage(resumed2, hello("resume", { roomCode: code, token: token2 }));
    await managerB.handleMessage(resumed1, { type: "ready", v: V, ready: true });
    await managerB.handleMessage(resumed2, { type: "ready", v: V, ready: true });

    expect(resumed1.messages.some((message) => message.type === "matchStart")).toBe(true);
    const record = await store.findRoomByCode(code);
    const match = await store.getMatch(record!.currentMatchId!);
    expect(match?.deckMeta?.p1?.name).toBe("Garen – Might of Demacia");
    expect(match?.deckMeta?.p2?.name).toBe("Annie – Dark Child");
  });

  it("persists a lobby deck change in the room record", async () => {
    const store = new MemoryOnlineStore({ now: () => 1_000 });
    const manager = managerOver(store);
    const p1 = new TestConnection("p1");
    await manager.handleMessage(p1, hello("create", { name: "Ana", seed: 7 }));
    const code = welcomeOf(p1).roomCode;
    await manager.handleMessage(p1, {
      type: "deck",
      v: V,
      deck: { kind: "starter", id: "garen" },
    });
    const record = await store.findRoomByCode(code);
    expect(record?.seatDecks?.p1?.meta.name).toBe("Garen – Might of Demacia");
    expect(record?.seatDecks?.p1?.list.legend).toBe("Garen - Might of Demacia");
  });

  it("refuses Ready on a rehydrated room instead of silently using the default starter", async () => {
    const store = new MemoryOnlineStore({ now: () => 1_000 });
    const managerA = managerOver(store);
    const p1 = new TestConnection("p1");
    await managerA.handleMessage(p1, hello("create", { name: "Ana", seed: 7 }));
    const code = welcomeOf(p1).roomCode;
    const token1 = welcomeOf(p1).token!;

    const managerB = managerOver(store);
    const resumed = new TestConnection("p1-restart", "test-p1");
    await managerB.handleMessage(resumed, hello("resume", { roomCode: code, token: token1 }));
    await managerB.handleMessage(resumed, { type: "ready", v: V, ready: true });
    expect(resumed.messages.at(-1)).toMatchObject({ type: "error", code: "invalid_deck" });
    const room = [...resumed.messages].reverse().find((message) => message.type === "room");
    expect(room?.type === "room" ? room.room.seats.p1?.deck : undefined).toBeUndefined();
    expect(resumed.messages.some((message) => message.type === "matchStart")).toBe(false);
  });
});
