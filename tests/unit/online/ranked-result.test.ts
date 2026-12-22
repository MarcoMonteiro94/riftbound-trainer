import { describe, expect, it } from "vitest";
import {
  MemoryOnlineStore,
  PROTOCOL_VERSION,
  type ClientMessage,
  type RankedMatchResult,
  type RankedResultView,
  type ServerMessage,
} from "@/lib/sim/online";
import { QueueService } from "@/server/online/queue-service";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";

const V = PROTOCOL_VERSION;
const TOKENS: Record<string, string> = { "tok-a": "acct-a", "tok-b": "acct-b" };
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

function furniture(store = new MemoryOnlineStore({ now: () => 1_000 }), now = () => 1_000) {
  const manager = new RoomManager({
    store,
    now,
    onError: () => {},
    sweepIntervalMs: 0,
    verifyAccessToken: verify,
    actionTimeoutMs: 600_000,
    disconnectGraceMs: 600_000,
  });
  new QueueService(manager.runtime, { now, ticketTtlMs: 10_000 });
  return { manager, store };
}

function queueJoin(extra: Record<string, unknown> = {}): Extract<ClientMessage, { type: "queue" }> {
  return { type: "queue", v: V, action: "join", ...extra };
}

async function pair(
  manager: RoomManager,
  mode: "casual" | "ranked",
): Promise<{
  alice: TestConnection;
  bob: TestConnection;
  code: string;
  tokenA: string;
  tokenB: string;
}> {
  const alice = new TestConnection("alice");
  const bob = new TestConnection("bob");
  await manager.handleMessage(alice, queueJoin({ mode, name: "Alice", authToken: "tok-a" }));
  await manager.handleMessage(bob, queueJoin({ mode, name: "Bob", authToken: "tok-b" }));
  const matchedA = [...alice.messages]
    .reverse()
    .find((message) => message.type === "queue" && message.state === "matched");
  const matchedB = [...bob.messages]
    .reverse()
    .find((message) => message.type === "queue" && message.state === "matched");
  if (matchedA?.type !== "queue" || matchedB?.type !== "queue") throw new Error("not matched");
  return {
    alice,
    bob,
    code: matchedA.roomCode!,
    tokenA: matchedA.token!,
    tokenB: matchedB.token!,
  };
}

async function concedeBy(manager: RoomManager, connection: TestConnection): Promise<void> {
  await manager.handleMessage(connection, {
    type: "intent",
    v: V,
    intentId: "concede-1",
    expectedSeq: 0,
    intent: { type: "concede", seat: "p1" },
  });
}

function matchedCode(connection: TestConnection): string {
  const matched = [...connection.messages]
    .reverse()
    .find((message) => message.type === "queue" && message.state === "matched");
  if (matched?.type !== "queue" || matched.roomCode === undefined) throw new Error("not matched");
  return matched.roomCode;
}

function rankedResults(connection: TestConnection) {
  return connection.messages.filter(
    (message): message is Extract<ServerMessage, { type: "rankedResult" }> =>
      message.type === "rankedResult",
  );
}

describe("Ranked result after a finished match (#1177)", () => {
  it("sends each seat its own before/after rating after the final state", async () => {
    const { manager, store } = furniture();
    const { alice, bob } = await pair(manager, "ranked");
    await concedeBy(manager, alice);

    const stateIndexA = alice.messages.findLastIndex((message) => message.type === "state");
    const resultIndexA = alice.messages.findLastIndex((message) => message.type === "rankedResult");
    expect(resultIndexA).toBeGreaterThan(stateIndexA);

    const resultA = rankedResults(alice).at(-1)!;
    const resultB = rankedResults(bob).at(-1)!;
    expect(resultA).toEqual({
      type: "rankedResult",
      v: V,
      matchId: expect.any(String),
      error: null,
      result: {
        matchId: expect.any(String),
        season: "1970-01",
        previousRating: 1500,
        profile: {
          season: "1970-01",
          rating: 1484,
          peakRating: 1500,
          games: 1,
          wins: 0,
          losses: 1,
        },
      },
    });
    expect(resultB.result).toEqual({
      matchId: resultA.result!.matchId,
      season: "1970-01",
      previousRating: 1500,
      profile: {
        season: "1970-01",
        rating: 1516,
        peakRating: 1516,
        games: 1,
        wins: 1,
        losses: 0,
      },
    });
    expect(resultB.result!.profile.rating - resultB.result!.previousRating).toBe(16);
    expect(resultA.result!.profile.rating - resultA.result!.previousRating).toBe(-16);
    expect(JSON.stringify(alice.messages)).not.toContain("acct-a");
    expect(JSON.stringify(alice.messages)).not.toContain("acct-b");
    expect(JSON.stringify(bob.messages)).not.toContain("acct-a");
    expect(JSON.stringify(alice.messages)).not.toContain("tok-a");

    const matchId = resultA.result!.matchId;
    expect(await store.getRankedMatch(matchId)).toMatchObject({
      matchId,
      p1RatingBefore: 1500,
      p1RatingAfter: 1484,
      p2RatingBefore: 1500,
      p2RatingAfter: 1516,
    });
  });

  it("never sends a rankedResult in a casual match", async () => {
    const { manager, store } = furniture();
    const { alice, bob } = await pair(manager, "casual");
    await concedeBy(manager, alice);
    expect(rankedResults(alice)).toEqual([]);
    expect(rankedResults(bob)).toEqual([]);
    expect(await store.listRankedMatches()).toEqual([]);
    const room = manager.runtime.roomsByCode.get(matchedCode(alice))!;
    const snapshot = manager.runtime.snapshotFor(room, "p1");
    expect(snapshot.rankedResult).toBeUndefined();
    expect(snapshot.rankedResultError).toBeUndefined();
  });

  it("sends an error state while keeping the result final when the rating store fails", async () => {
    class FailingRankedStore extends MemoryOnlineStore {
      override async recordRankedMatch(): Promise<RankedMatchResult> {
        throw new Error("ranked store offline");
      }
    }
    const store = new FailingRankedStore({ now: () => 1_000 });
    const { manager } = furniture(store);
    const { alice, bob } = await pair(manager, "ranked");
    await concedeBy(manager, alice);
    for (const connection of [alice, bob]) {
      expect(connection.messages.some((message) => message.type === "state")).toBe(true);
      expect(rankedResults(connection).at(-1)).toMatchObject({
        type: "rankedResult",
        result: null,
        error: "Ranked rating is unavailable.",
      });
    }
    const room = manager.runtime.roomsByCode.get(matchedCode(alice))!;
    expect(room.status).toBe("finished");
    expect(room.session?.state.status.kind).toBe("finished");
  });

  it("does not carry the previous rankedResult into the rematch matchStart snapshot", async () => {
    const { manager } = furniture();
    const { alice, bob } = await pair(manager, "ranked");
    await concedeBy(manager, alice);
    const firstA = rankedResults(alice).at(-1)!.result as RankedResultView;
    const firstMatchId = firstA.matchId;

    // Both seats vote for a rematch: the new match starts with seq 0.
    await manager.handleMessage(alice, { type: "rematch", v: V });
    await manager.handleMessage(bob, { type: "rematch", v: V });
    for (const connection of [alice, bob]) {
      const starts = connection.messages.filter(
        (message): message is Extract<ServerMessage, { type: "matchStart" }> =>
          message.type === "matchStart",
      );
      expect(starts).toHaveLength(2);
      const rematchStart = starts.at(-1)!.snapshot;
      expect(rematchStart.matchId).not.toBe(firstMatchId);
      expect(rematchStart.seq).toBe(0);
      expect(rematchStart.rankedResult).toBeUndefined();
      expect(rematchStart.rankedResultError).toBeUndefined();
    }

    // Finishing the rematch sends the new result computed from the new rating.
    await manager.handleMessage(alice, {
      type: "intent",
      v: V,
      intentId: "concede-2",
      expectedSeq: 0,
      intent: { type: "concede", seat: "p1" },
    });
    const secondA = rankedResults(alice).at(-1)!;
    expect(secondA.matchId).not.toBe(firstMatchId);
    expect(secondA.result?.previousRating).toBe(firstA.profile.rating);
  });

  it("rehydrates the own rankedResult in the welcome snapshot after a restart", async () => {
    const { manager, store } = furniture();
    const { alice, code, tokenA } = await pair(manager, "ranked");
    await concedeBy(manager, alice);
    const expected = rankedResults(alice).at(-1)!.result as RankedResultView;
    await manager.drain();

    const restarted = furniture(store, () => 1_000);
    const resumed = new TestConnection("alice-resumed");
    await restarted.manager.handleMessage(resumed, {
      type: "hello",
      v: V,
      action: "resume",
      roomCode: code,
      token: tokenA,
      authToken: "tok-a",
    });
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type !== "welcome") throw new Error("missing welcome");
    expect(welcome.snapshot?.rankedResult).toEqual(expected);
    expect(welcome.snapshot?.rankedResultError).toBeUndefined();
  });
});
