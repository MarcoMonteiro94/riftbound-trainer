import { describe, expect, it, vi } from "vitest";
import {
  MemoryOnlineStore,
  PROTOCOL_VERSION,
  type ClientMessage,
  type DeckChoice,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import { QueueService, type RateLimitConfig } from "@/server/online/queue-service";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";

const V = PROTOCOL_VERSION;
const TOKENS: Record<string, string> = {
  "tok-a": "acct-a",
  "tok-b": "acct-b",
  "tok-c": "acct-c",
  "tok-d": "acct-d",
};
const ACCOUNTS = {
  a: "acct-a",
  b: "acct-b",
  c: "acct-c",
  d: "acct-d",
} as const;

const verify = async (token: string) =>
  TOKENS[token] === undefined ? null : { id: TOKENS[token]!, email: null, beta: true };

class TestConnection implements RoomConnection {
  readonly id: string;
  readonly messages: ServerMessage[] = [];
  accountId?: string;

  constructor(id: string, accountId: string | null = `test-${id}`) {
    this.id = id;
    this.accountId = accountId === null ? undefined : accountId;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(): void {}
}

interface Scheduled {
  readonly callback: () => void;
  readonly ms: number;
  cancelled: boolean;
}

function fakeClock(start = 1_000) {
  let current = start;
  return {
    now: () => current,
    advance(ms: number) {
      current += ms;
    },
  };
}

function furniture(
  options: {
    readonly ticketTtlMs?: number;
    readonly accountActionRateLimit?: RateLimitConfig;
    readonly disconnectGraceMs?: number;
    readonly actionTimeoutMs?: number;
  } = {},
) {
  const clock = fakeClock();
  const schedules: Scheduled[] = [];
  const schedule = (callback: () => void, ms: number) => {
    const item: Scheduled = { callback, ms, cancelled: false };
    schedules.push(item);
    return {
      cancel() {
        item.cancelled = true;
      },
    };
  };
  const store = new MemoryOnlineStore({ now: clock.now });
  const manager = new RoomManager({
    store,
    now: clock.now,
    onError: () => {},
    sweepIntervalMs: 0,
    verifyAccessToken: verify,
    schedule,
    actionTimeoutMs: options.actionTimeoutMs ?? 600_000,
    disconnectGraceMs: options.disconnectGraceMs ?? 600_000,
  });
  const queue = new QueueService(manager.runtime, {
    now: clock.now,
    ticketTtlMs: options.ticketTtlMs ?? 10_000,
    schedule,
    ...(options.accountActionRateLimit === undefined
      ? {}
      : { accountActionRateLimit: options.accountActionRateLimit }),
  });
  return { clock, schedules, store, manager, queue };
}

function queueMessage(
  extra: Partial<Omit<Extract<ClientMessage, { type: "queue" }>, "type" | "v">> = {},
): Extract<ClientMessage, { type: "queue" }> {
  return { type: "queue", v: V, action: "join", ...extra };
}

function queueMessages(connection: TestConnection) {
  return connection.messages.filter(
    (message): message is Extract<ServerMessage, { type: "queue" }> => message.type === "queue",
  );
}

function snapshots(connection: TestConnection): MatchSnapshot[] {
  const out: MatchSnapshot[] = [];
  for (const message of connection.messages) {
    if (message.type === "matchStart") out.push(message.snapshot);
    if (message.type === "welcome" && message.snapshot !== undefined) out.push(message.snapshot);
  }
  return out;
}

function latestSnapshot(connection: TestConnection): MatchSnapshot | undefined {
  return snapshots(connection).at(-1);
}

const DEFAULT_DECK: DeckChoice = { kind: "starter", id: "annie" };

describe("QueueService Casual/Ranked (#1008)", () => {
  it("keeps old clients (no mode) on casual and marks room/snapshot as casual", async () => {
    const { manager, store } = furniture();
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");
    await manager.handleMessage(alice, queueMessage({ name: "Alice", deck: DEFAULT_DECK }));
    expect(queueMessages(alice).at(-1)).toMatchObject({
      type: "queue",
      state: "waiting",
      mode: "casual",
      position: 1,
    });
    expect(queueMessages(alice).at(-1)).not.toHaveProperty("rating");

    await manager.handleMessage(bob, queueMessage({ name: "Bob" }));
    const matchedA = queueMessages(alice).at(-1);
    const matchedB = queueMessages(bob).at(-1);
    expect(matchedA).toMatchObject({ state: "matched", mode: "casual", seat: "p1" });
    expect(matchedB).toMatchObject({ state: "matched", mode: "casual", seat: "p2" });
    expect(matchedA?.roomCode).toBe(matchedB?.roomCode);
    expect(latestSnapshot(alice)?.mode).toBe("casual");
    expect(latestSnapshot(bob)?.mode).toBe("casual");
    const room = manager.runtime.roomsByCode.get(matchedA!.roomCode!);
    expect(room?.record.mode).toBe("casual");
    expect(manager.runtime.roomView(room!).ratings).toBeUndefined();
    expect(room?.record.seats.p1?.accountId).toBe("test-alice");
    expect(await store.listRankedMatches()).toEqual([]);
  });

  it("casual accepts an authenticated account but never touches ranked rating", async () => {
    const { manager, store, clock } = furniture();
    const profileLookup = vi.spyOn(store, "getRankedProfile");
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");
    await manager.handleMessage(
      alice,
      queueMessage({ mode: "casual", name: "Alice", authToken: "tok-a" }),
    );
    const waiting = queueMessages(alice).at(-1);
    expect(waiting).toMatchObject({
      state: "waiting",
      mode: "casual",
      position: 1,
    });
    expect(waiting, "casual waiting frame leaked ranked rating").not.toHaveProperty("rating");
    expect(profileLookup, "casual join must not read the ranked profile").not.toHaveBeenCalled();
    await manager.handleMessage(
      bob,
      queueMessage({ mode: "casual", name: "Bob", authToken: "tok-b" }),
    );
    const room = manager.runtime.roomsByCode.get(queueMessages(alice).at(-1)!.roomCode!)!;
    expect(room.seats.p1?.accountId).toBe(ACCOUNTS.a);
    expect(room.seats.p2?.accountId).toBe(ACCOUNTS.b);
    await manager.handleMessage(alice, {
      type: "intent",
      v: V,
      intentId: "casual-concede",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });
    expect(room.status).toBe("finished");
    expect(profileLookup).not.toHaveBeenCalled();
    expect(await store.getRankedProfile(ACCOUNTS.a, "1970-01")).toBeNull();
    expect(await store.getRankedProfile(ACCOUNTS.b, "1970-01")).toBeNull();
    expect(await store.listRankedMatches({ season: "1970-01" })).toEqual([]);
    void clock;
  });

  it("rejects guests without a session before queueing", async () => {
    const { manager, queue } = furniture();
    const guest = new TestConnection("guest", null);
    await manager.handleMessage(guest, queueMessage({ mode: "ranked", name: "Guest" }));
    expect(guest.messages.at(-1)).toMatchObject({
      type: "error",
      code: "unauthorized",
      message: "Sign in to play online",
    });
    expect(queue.pendingCount).toBe(0);
    expect(guest.messages.some((message) => message.type === "matchStart")).toBe(false);
  });

  it("rejects ranked with an invalid token with unauthorized and no queue entry", async () => {
    const { manager, queue } = furniture();
    const forged = new TestConnection("forged");
    await manager.handleMessage(
      forged,
      queueMessage({ mode: "ranked", name: "Eve", authToken: "bad-token" }),
    );
    expect(forged.messages.at(-1)).toMatchObject({
      type: "error",
      code: "unauthorized",
      message: "Invalid account token",
    });
    expect(JSON.stringify(forged.messages)).not.toContain("bad-token");
    expect(queue.pendingCount).toBe(0);
  });

  it("pairs two verified ranked accounts, applies rating once on concede and hides identities", async () => {
    const { manager, store } = furniture();
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");

    await manager.handleMessage(
      alice,
      queueMessage({ mode: "ranked", name: "Alice", authToken: "tok-a" }),
    );
    const waitingA = queueMessages(alice).at(-1);
    expect(waitingA).toMatchObject({
      state: "waiting",
      mode: "ranked",
      position: 1,
      rating: { season: "1970-01", rating: 1500, peakRating: 1500, games: 0 },
    });
    expect(waitingA?.rating).not.toHaveProperty("accountId");

    await manager.handleMessage(
      bob,
      queueMessage({ mode: "ranked", name: "Bob", authToken: "tok-b" }),
    );
    const matchedA = queueMessages(alice).at(-1);
    const matchedB = queueMessages(bob).at(-1);
    expect(matchedA).toMatchObject({
      state: "matched",
      mode: "ranked",
      seat: "p1",
      ratings: { p1: 1500, p2: 1500 },
    });
    expect(matchedB).toMatchObject({
      state: "matched",
      mode: "ranked",
      seat: "p2",
      ratings: { p1: 1500, p2: 1500 },
    });
    expect(matchedA?.roomCode).toBe(matchedB?.roomCode);
    expect(latestSnapshot(alice)?.mode).toBe("ranked");
    expect(latestSnapshot(bob)?.mode).toBe("ranked");

    const room = manager.runtime.roomsByCode.get(matchedA!.roomCode!)!;
    expect(room.record.mode).toBe("ranked");
    expect(room.seats.p1?.accountId).toBe(ACCOUNTS.a);
    expect(room.seats.p2?.accountId).toBe(ACCOUNTS.b);
    expect(manager.runtime.roomView(room).ratings).toEqual({ p1: 1500, p2: 1500 });

    const wireA = JSON.stringify(alice.messages);
    const wireB = JSON.stringify(bob.messages);
    for (const token of Object.keys(TOKENS)) {
      expect(wireA).not.toContain(token);
      expect(wireB).not.toContain(token);
    }
    for (const account of Object.values(ACCOUNTS)) {
      expect(wireA).not.toContain(account);
      expect(wireB).not.toContain(account);
    }

    // p1 concedes: counts as a loss for p1 and a win for p2 (K=32 -> 1484/1516).
    await manager.handleMessage(alice, {
      type: "intent",
      v: V,
      intentId: "ranked-concede",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });
    expect(room.status).toBe("finished");
    expect(await store.getRankedProfile(ACCOUNTS.a, "1970-01")).toMatchObject({
      rating: 1484,
      peakRating: 1500,
      games: 1,
      wins: 0,
      losses: 1,
    });
    expect(await store.getRankedProfile(ACCOUNTS.b, "1970-01")).toMatchObject({
      rating: 1516,
      peakRating: 1516,
      games: 1,
      wins: 1,
      losses: 0,
    });
    const matches = await store.listRankedMatches({ season: "1970-01" });
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      season: "1970-01",
      accountP1: ACCOUNTS.a,
      accountP2: ACCOUNTS.b,
      winnerSeat: "p2",
      winnerAccountId: ACCOUNTS.b,
      reason: "concede",
      p1RatingBefore: 1500,
      p1RatingAfter: 1484,
      p2RatingBefore: 1500,
      p2RatingAfter: 1516,
    });

    // Double finalize/reconnect notification is idempotent for the same match.
    await manager.runtime.notifyMatchFinished(room, room.session!);
    expect((await store.getRankedProfile(ACCOUNTS.b, "1970-01"))?.rating).toBe(1516);
    expect((await store.getRankedProfile(ACCOUNTS.b, "1970-01"))?.games).toBe(1);
    expect(await store.listRankedMatches({ season: "1970-01" })).toHaveLength(1);
  });

  it("expands the ranked window over time and pairs via the scheduled pair timer", async () => {
    const { manager, store, clock, schedules } = furniture({ ticketTtlMs: 10_000 });
    // Seed acct-a above the base window: 8 wins vs fresh accounts.
    for (let index = 0; index < 8; index += 1) {
      await store.recordRankedMatch({
        matchId: `seed-${index}`,
        accountP1: ACCOUNTS.a,
        accountP2: `seed-dummy-${index}`,
        winnerSeat: "p1",
        reason: "victory",
        now: clock.now(),
      });
    }
    const seeded = (await store.getRankedProfile(ACCOUNTS.a, "1970-01"))!;
    const diff = seeded.rating - 1500;
    expect(diff).toBeGreaterThanOrEqual(100);

    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");
    await manager.handleMessage(
      alice,
      queueMessage({ mode: "ranked", name: "Alice", authToken: "tok-a" }),
    );
    expect(queueMessages(alice).at(-1)).toMatchObject({
      state: "waiting",
      rating: { rating: seeded.rating },
    });
    await manager.handleMessage(
      bob,
      queueMessage({ mode: "ranked", name: "Bob", authToken: "tok-b" }),
    );
    // Diff > base 100: no immediate match, both waiting with their positions.
    expect(queueMessages(alice).at(-1)).toMatchObject({ state: "waiting", position: 1 });
    expect(queueMessages(bob).at(-1)).toMatchObject({ state: "waiting", position: 2 });
    expect(queueMessages(bob).some((message) => message.state === "matched")).toBe(false);

    const expectedWaitMs = Math.ceil((diff - 100) / 25) * 1000;
    const pairTimer = schedules.find((item) => !item.cancelled && item.ms === expectedWaitMs);
    expect(pairTimer, "ranked pair timer scheduled for the expanded window").toBeDefined();

    clock.advance(expectedWaitMs);
    pairTimer!.callback();
    await manager.drain();

    expect(queueMessages(alice).at(-1)).toMatchObject({ state: "matched", mode: "ranked" });
    expect(queueMessages(bob).at(-1)).toMatchObject({ state: "matched", mode: "ranked" });
    expect(queueMessages(alice).at(-1)?.roomCode).toBe(queueMessages(bob).at(-1)?.roomCode);
  });

  it("cancels, times out and closes ranked tickets cleanly", async () => {
    const { manager, queue, clock, schedules } = furniture({ ticketTtlMs: 500 });
    const alice = new TestConnection("alice");
    await manager.handleMessage(
      alice,
      queueMessage({ mode: "ranked", name: "Alice", authToken: "tok-a" }),
    );
    expect(queue.pendingCount).toBe(1);
    await manager.handleMessage(alice, queueMessage({ action: "cancel" }));
    expect(queueMessages(alice).at(-1)).toMatchObject({ state: "cancelled", mode: "ranked" });
    expect(queue.pendingCount).toBe(0);

    await manager.handleMessage(
      alice,
      queueMessage({ mode: "ranked", name: "Alice", authToken: "tok-a" }),
    );
    expect(queue.pendingCount).toBe(1);
    const expiry = schedules.find((item) => !item.cancelled && item.ms === 500);
    expect(expiry).toBeDefined();
    clock.advance(500);
    expiry!.callback();
    await manager.drain();
    expect(queueMessages(alice).at(-1)).toMatchObject({ state: "cancelled", mode: "ranked" });
    expect(queue.pendingCount).toBe(0);

    const bob = new TestConnection("bob");
    await manager.handleMessage(
      bob,
      queueMessage({ mode: "ranked", name: "Bob", authToken: "tok-b" }),
    );
    expect(queue.pendingCount).toBe(1);
    await manager.handleDisconnect(bob);
    expect(queue.pendingCount).toBe(0);

    const carol = new TestConnection("carol");
    await manager.handleMessage(
      carol,
      queueMessage({ mode: "ranked", name: "Carol", authToken: "tok-c" }),
    );
    queue.close();
    expect(queue.pendingCount).toBe(0);
  });

  it("rejects a second connection of the same account while it is queued", async () => {
    const { manager, queue } = furniture();
    const first = new TestConnection("first");
    const second = new TestConnection("second");
    await manager.handleMessage(
      first,
      queueMessage({ mode: "ranked", name: "Alice", authToken: "tok-a" }),
    );
    await manager.handleMessage(
      second,
      queueMessage({ mode: "ranked", name: "Alice Alt", authToken: "tok-a" }),
    );
    expect(second.messages.at(-1)).toMatchObject({
      type: "error",
      code: "not_allowed",
      message: "This account is already in the queue",
    });
    expect(queue.pendingCount).toBe(1);
    await manager.handleMessage(first, queueMessage({ action: "cancel" }));
    await manager.handleMessage(
      second,
      queueMessage({ mode: "ranked", name: "Alice Alt", authToken: "tok-a" }),
    );
    expect(queueMessages(second).at(-1)).toMatchObject({ state: "waiting", mode: "ranked" });
  });

  it("rate-limits queue joins per account across new connections", async () => {
    const { manager, queue } = furniture({
      accountActionRateLimit: { maxActions: 2, windowMs: 10_000 },
    });
    const first = new TestConnection("first");
    await manager.handleMessage(
      first,
      queueMessage({ mode: "ranked", name: "Alice", authToken: "tok-a" }),
    );
    await manager.handleMessage(first, queueMessage({ action: "cancel" }));
    await manager.handleMessage(
      first,
      queueMessage({ mode: "ranked", name: "Alice", authToken: "tok-a" }),
    );
    await manager.handleMessage(first, queueMessage({ action: "cancel" }));

    const second = new TestConnection("second");
    await manager.handleMessage(
      second,
      queueMessage({ mode: "ranked", name: "Alice", authToken: "tok-a" }),
    );
    expect(second.messages.at(-1)).toMatchObject({
      type: "error",
      code: "rate_limited",
      message: "Too many queue actions; slow down",
    });
    expect(queue.pendingCount).toBe(0);
  });

  it("applies ranked rating when a disconnect-grace expiry concedes the absent seat", async () => {
    const { manager, store, clock, schedules } = furniture({ disconnectGraceMs: 50 });
    const alice = new TestConnection("alice");
    const bob = new TestConnection("bob");
    await manager.handleMessage(
      alice,
      queueMessage({ mode: "ranked", name: "Alice", authToken: "tok-a" }),
    );
    await manager.handleMessage(
      bob,
      queueMessage({ mode: "ranked", name: "Bob", authToken: "tok-b" }),
    );
    const roomCode = queueMessages(alice).at(-1)!.roomCode!;
    expect(manager.runtime.roomsByCode.get(roomCode)?.record.mode).toBe("ranked");

    await manager.handleDisconnect(bob);
    const graceTimer = schedules.find((item) => !item.cancelled && item.ms === 50);
    expect(graceTimer).toBeDefined();
    clock.advance(50);
    graceTimer!.callback();
    await manager.drain();

    const room = manager.runtime.roomsByCode.get(roomCode);
    expect(room?.status).toBe("finished");
    // Absent p2 conceded: p1 wins (+16), p2 loses (-16).
    expect(await store.getRankedProfile(ACCOUNTS.a, "1970-01")).toMatchObject({ rating: 1516 });
    expect(await store.getRankedProfile(ACCOUNTS.b, "1970-01")).toMatchObject({ rating: 1484 });
  });
});
