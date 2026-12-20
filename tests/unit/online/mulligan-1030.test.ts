import { describe, expect, it } from "vitest";
import {
  MatchSession,
  PROTOCOL_VERSION,
  type ClientMessage,
  type ServerMessage,
} from "@/lib/sim/online";
import { MemoryOnlineStore } from "@/lib/sim/online";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import { starterMatchSetup } from "@/lib/sim/cards";
import type { IntentInput } from "@/lib/sim/engine";

const V = PROTOCOL_VERSION;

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

function hello(
  action: "create" | "join" | "resume",
  extra: Partial<Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">> = {},
): Extract<ClientMessage, { type: "hello" }> {
  return { type: "hello", v: V, action, ...extra };
}

interface Latest {
  readonly seq: number;
  readonly view: Extract<ServerMessage, { type: "state" }>["view"];
  readonly legal: readonly IntentInput[];
}

function latest(connection: TestConnection): Latest | null {
  let current: Latest | null = null;
  for (const message of connection.messages) {
    if (message.type === "welcome" && message.snapshot !== undefined) {
      const snapshot = message.snapshot;
      current = { seq: snapshot.seq, view: snapshot.view, legal: snapshot.legal };
    } else if (message.type === "matchStart") {
      const snapshot = message.snapshot;
      current = { seq: snapshot.seq, view: snapshot.view, legal: snapshot.legal };
    } else if (message.type === "state") {
      current = { seq: message.seq, view: message.view, legal: message.legal };
    }
  }
  return current;
}

async function send(
  manager: RoomManager,
  connection: TestConnection,
  intent: IntentInput,
  intentId: string,
): Promise<void> {
  const state = latest(connection);
  if (state === null) throw new Error("missing state");
  await manager.handleMessage(connection, {
    type: "intent",
    v: V,
    intentId,
    expectedSeq: state.seq,
    intent,
  });
}

async function roomWithMulligan(seed = 7) {
  const manager = new RoomManager({
    store: new MemoryOnlineStore({ now: () => 1_000 }),
    now: () => 1_000,
    onError: () => {},
    sweepIntervalMs: 0,
    actionTimeoutMs: 60_000,
    disconnectGraceMs: 60_000,
  });
  const p1 = new TestConnection("p1");
  await manager.handleMessage(p1, hello("create", { name: "Alice", seed }));
  const welcome1 = p1.messages.find((message) => message.type === "welcome");
  if (welcome1?.type !== "welcome") throw new Error("missing welcome for p1");
  const code = welcome1.roomCode;
  const token1 = welcome1.token!;
  const p2 = new TestConnection("p2");
  await manager.handleMessage(p2, hello("join", { roomCode: code, name: "Bob" }));
  const welcome2 = p2.messages.find((message) => message.type === "welcome");
  if (welcome2?.type !== "welcome") throw new Error("missing welcome for p2");
  const token2 = welcome2.token!;
  await manager.handleMessage(p1, { type: "ready", v: V, ready: true });
  await manager.handleMessage(p2, { type: "ready", v: V, ready: true });

  const firstPick = latest(p1)!.legal.find((intent) => intent.type === "chooseBattlefield")!;
  await send(manager, p1, firstPick, "bf-p1");
  const secondPick = latest(p2)!.legal.find((intent) => intent.type === "chooseBattlefield")!;
  await send(manager, p2, secondPick, "bf-p2");
  const tossState = latest(p1)!;
  const coinState = tossState.legal.some((intent) => intent.type === "chooseTurnOrder") ? p1 : p2;
  const order = latest(coinState)!.legal.find((intent) => intent.type === "chooseTurnOrder")!;
  await send(manager, coinState, { ...order, order: "first" }, "turn-order");
  const atMulligan = latest(p1)!;
  expect(atMulligan.view.turn.phase).toBe("mulligan");
  expect(atMulligan.view.turn.mulliganPending).toEqual({ p1: true, p2: true });
  return { manager, p1, p2, code, token1, token2, atMulligan };
}

describe("simultaneous mulligan on the online server (#1030)", () => {
  it("accepts both seats' choices before either waits, in any arrival order, and resolves atomically", async () => {
    const first = await roomWithMulligan();
    const seq = first.atMulligan.seq;
    const p1Hand = latest(first.p1)!.view.players.p1.hand;
    const p2Hand = latest(first.p2)!.view.players.p2.hand;
    const p1Choice = p1Hand.slice(0, 2);
    const p2Choice = p2Hand.slice(0, 1);

    // Both clients send against the same (stale) seq, as when two humans click at once.
    const p1Intent: IntentInput = { type: "mulligan", seat: "p1", cardIds: p1Choice };
    const p2Intent: IntentInput = { type: "mulligan", seat: "p2", cardIds: p2Choice };
    await Promise.all([
      first.manager.handleMessage(first.p1, {
        type: "intent",
        v: V,
        intentId: "m-p1",
        expectedSeq: seq,
        intent: p1Intent,
      }),
      first.manager.handleMessage(first.p2, {
        type: "intent",
        v: V,
        intentId: "m-p2",
        expectedSeq: seq,
        intent: p2Intent,
      }),
    ]);
    expect(latest(first.p1)!.seq).toBe(seq + 1);
    expect(latest(first.p2)!.seq).toBe(seq + 1);
    expect(latest(first.p1)!.view.turn.phase).toBe("mulligan");
    const acceptedSeat = latest(first.p1)!.view.turn.mulliganPending.p1 === false ? "p1" : "p2";
    const rejectedSeat = acceptedSeat === "p1" ? "p2" : "p1";
    expect(latest(first.p1)!.view.turn.mulliganPending).toEqual({
      p1: acceptedSeat === "p1" ? false : true,
      p2: acceptedSeat === "p2" ? false : true,
    });
    const losingConnection = rejectedSeat === "p1" ? first.p1 : first.p2;
    expect(losingConnection.messages.at(-1)).toMatchObject({
      type: "rejected",
      code: "stale_seq",
    });
    // The loser retries the same choice with the fresh seq (the retry extension does this).
    await send(
      first.manager,
      losingConnection,
      rejectedSeat === "p1" ? p1Intent : p2Intent,
      `${rejectedSeat}-retry`,
    );
    expect(latest(first.p1)!.seq).toBe(seq + 2);
    expect(latest(first.p2)!.seq).toBe(seq + 2);
    const after = latest(first.p1)!;
    expect(after.view.turn.phase).toBe("ready");
    expect(after.view.turn.mulliganPending).toEqual({ p1: false, p2: false });
    expect(after.view.players.p1.hand).toHaveLength(4);
    expect(after.view.players.p2.hand).toHaveLength(4);
    // The swaps really happened: the selected opening cards left each hand.
    for (const id of p2Choice) expect(after.view.players.p2.hand).not.toContain(id);
    // The first applied log entry never exposed a mulligan count before resolution.
    const firstEntry = first.p1.messages.find(
      (message) => message.type === "state" && message.entry.intent.type === "mulligan",
    ) as Extract<ServerMessage, { type: "state" }> | undefined;
    expect(firstEntry?.entry.intent).toMatchObject({ type: "mulligan", seat: acceptedSeat });
    expect(firstEntry?.entry.events).toEqual([{ kind: "mulliganChosen", seat: acceptedSeat }]);
  });

  it("keeps a locked-in choice hidden and reconnects preserve both seats' state", async () => {
    const { manager, p1, p2, code, token1, token2 } = await roomWithMulligan();
    const p1Hand = latest(p1)!.view.players.p1.hand;
    const chosen = p1Hand.slice(0, 2);
    const kept = p1Hand.slice(2);
    const primitive: IntentInput = { type: "mulligan", seat: "p1", cardIds: chosen };
    await send(manager, p1, primitive, "p1-lock");
    expect(latest(p2)!.view.turn.phase).toBe("mulligan");
    expect(latest(p2)!.view.turn.mulliganPending).toEqual({ p1: false, p2: true });
    // What p1 picked never reaches p2: no hidden field, no count event, no chosen card ids.
    const p2Wire = JSON.stringify(p2.messages);
    expect(p2Wire).not.toContain("hiddenMulligan");
    expect(p2Wire).not.toContain('"kind":"mulligan"');
    for (const id of chosen) expect(JSON.stringify(latest(p2)!.view)).not.toContain(id);
    expect(latest(p1)!.legal.map((intent) => intent.type)).toEqual(["concede"]);
    expect(latest(p2)!.legal.some((intent) => intent.type === "mulligan")).toBe(true);

    // p1 drops before p2 chooses; resuming with its token preserves the locked choice.
    await manager.handleDisconnect(p1);
    const resumed = new TestConnection("p1-resumed", "test-p1");
    await manager.handleMessage(resumed, hello("resume", { roomCode: code, token: token1 }));
    const welcome = resumed.messages.find((message) => message.type === "welcome");
    expect(welcome?.type).toBe("welcome");
    if (welcome?.type === "welcome") {
      expect(welcome.snapshot?.view.turn.mulliganPending).toEqual({ p1: false, p2: true });
      expect(JSON.stringify(welcome.snapshot)).not.toContain("hiddenMulligan");
      expect(welcome.snapshot?.legal.map((intent) => intent.type)).toEqual(["concede"]);
    }
    // A late duplicate from p1 is rejected; p2 can still finish.
    await manager.handleMessage(resumed, {
      type: "intent",
      v: V,
      intentId: "p1-late",
      expectedSeq: latest(resumed)!.seq,
      intent: primitive,
    });
    expect(resumed.messages.at(-1)).toMatchObject({ type: "rejected", code: "invalid_intent" });

    // p2 drops before choosing too; its reconnect still has the mulligan prompt.
    await manager.handleDisconnect(p2);
    const resumedP2 = new TestConnection("p2-resumed", "test-p2");
    await manager.handleMessage(resumedP2, hello("resume", { roomCode: code, token: token2 }));
    const welcomeP2 = resumedP2.messages.find((message) => message.type === "welcome");
    expect(welcomeP2?.type).toBe("welcome");
    if (welcomeP2?.type === "welcome") {
      expect(welcomeP2.snapshot?.view.turn.mulliganPending).toEqual({ p1: false, p2: true });
      expect(welcomeP2.snapshot?.legal.some((intent) => intent.type === "mulligan")).toBe(true);
    }
    await send(manager, resumedP2, { type: "mulligan", seat: "p2", cardIds: [] }, "p2-lock");
    const after = latest(resumed)!;
    expect(after.view.turn.phase).toBe("ready");
    expect(after.view.players.p1.hand).toHaveLength(4);
    for (const id of kept) expect(after.view.players.p1.hand).toContain(id);
    for (const id of chosen) expect(after.view.players.p1.hand).not.toContain(id);
  });

  it("shows the same snapshot for the opponent and spectator whatever the hidden choice was", () => {
    const setup = starterMatchSetup(7);
    const sessionA = MatchSession.fromConfig(setup.config, setup.defs);
    const sessionB = MatchSession.fromConfig(setup.config, setup.defs);
    const hand = sessionA.state.players.p1.hand;
    const chooseTwo = { type: "mulligan", seat: "p1", cardIds: hand.slice(0, 2) } as const;
    const keep: IntentInput = { type: "mulligan", seat: "p1", cardIds: [] };
    expect(sessionA.apply("p1", { intentId: "a", expectedSeq: 0, intent: chooseTwo }).ok).toBe(
      true,
    );
    expect(sessionB.apply("p1", { intentId: "b", expectedSeq: 0, intent: keep }).ok).toBe(true);
    expect(JSON.stringify(sessionA.snapshotFor("p2"))).toBe(
      JSON.stringify(sessionB.snapshotFor("p2")),
    );
    expect(JSON.stringify(sessionA.snapshotFor("p1"))).toBe(
      JSON.stringify(sessionB.snapshotFor("p1")),
    );
    expect(JSON.stringify(sessionA.snapshotForSpectator())).toBe(
      JSON.stringify(sessionB.snapshotForSpectator()),
    );
  });
});
