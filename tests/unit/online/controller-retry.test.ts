import { describe, expect, it } from "vitest";
import { starterMatchSetup } from "@/lib/sim/cards";
import type { IntentInput } from "@/lib/sim/engine";
import { createRemoteMatchController } from "@/lib/sim/client";
import {
  MatchSession,
  PROTOCOL_VERSION,
  type ClientMessage,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";

class FakeConnection implements OnlineConnection {
  status: ConnectionStatus = "connected";
  readonly sent: ClientMessage[] = [];
  send(message: ClientMessage): boolean {
    if (this.status !== "connected") return false;
    this.sent.push(message);
    return true;
  }
  close(): void {
    this.status = "closed";
  }
  dispose(): void {
    this.status = "closed";
  }
}

function interactiveSetup(seed = 7) {
  const base = starterMatchSetup(seed);
  const config = { ...base.config, setup: "interactive" as const };
  const session = MatchSession.fromConfig(config, base.defs);
  const snapshot = session.snapshotFor("p1");
  const connection = new FakeConnection();
  const controller = createRemoteMatchController({
    connection,
    roomCode: "ROOM2345",
    seat: "p1",
    initial: snapshot,
  });
  return { session, snapshot, connection, controller };
}

function atMulligan(seed = 7, seat: "p1" | "p2" = "p1") {
  const base = starterMatchSetup(seed);
  const session = MatchSession.fromConfig({ ...base.config, setup: "interactive" }, base.defs);
  const applyAt = (intent: IntentInput) =>
    session.apply(intent.seat, {
      intentId: `setup-${session.state.seq}-${intent.seat}`,
      expectedSeq: session.state.seq,
      intent,
    });
  expect(applyAt({ type: "chooseBattlefield", seat: "p1", index: 0 }).ok).toBe(true);
  expect(applyAt({ type: "chooseBattlefield", seat: "p2", index: 0 }).ok).toBe(true);
  const winner = session.state.setup!.coinWinner!;
  expect(applyAt({ type: "chooseTurnOrder", seat: winner, order: "first" }).ok).toBe(true);
  expect(session.state.turn.phase).toBe("mulligan");
  const snapshot = session.snapshotFor(seat);
  const connection = new FakeConnection();
  const controller = createRemoteMatchController({
    connection,
    roomCode: "ROOM2345",
    seat,
    initial: snapshot,
  });
  return { session, snapshot, connection, controller };
}

function stateMessage(
  session: MatchSession,
  snapshot: MatchSnapshot,
): Extract<ServerMessage, { type: "state" }> {
  const entry = snapshot.log.at(-1);
  if (entry === undefined) throw new Error("missing log entry");
  return {
    type: "state",
    v: PROTOCOL_VERSION,
    matchId: snapshot.matchId,
    seq: snapshot.seq,
    view: snapshot.view,
    legal: snapshot.legal,
    defsAdded: {},
    entry,
    clocks: snapshot.clocks,
    presence: snapshot.presence,
    rematch: snapshot.rematch,
  };
}

function rejected(intentId: string, seq: number): Extract<ServerMessage, { type: "rejected" }> {
  return {
    type: "rejected",
    v: PROTOCOL_VERSION,
    intentId,
    code: "stale_seq",
    message: `Expected seq 0, but the game is at ${seq}`,
    seq,
  };
}

function chooseBattlefield(session: MatchSession, seat: "p1" | "p2", index: number) {
  return session.apply(seat, {
    intentId: `${seat}-pick-${index}`,
    expectedSeq: session.state.seq,
    intent: { type: "chooseBattlefield", seat, index },
  });
}

describe("RemoteMatchController D4 retry (#872)", () => {
  it("retries a pending chooseBattlefield on stale_seq with the fresh seq and consumes the rejection", () => {
    const { session, connection, controller } = interactiveSetup();
    const result = controller.dispatch({ type: "chooseBattlefield", seat: "p1", index: 1 });
    expect(result).toEqual({ ok: true, queued: true });
    expect(connection.sent).toHaveLength(1);
    const first = connection.sent[0]!;
    if (first.type !== "intent") throw new Error("not an intent");
    expect(first.expectedSeq).toBe(0);

    // The opponent picks first: the server advances to seq 1 and p1 is still pending.
    const opponent = chooseBattlefield(session, "p2", 0);
    expect(opponent.ok).toBe(true);
    const next = session.snapshotFor("p1");
    expect(next.seq).toBe(1);
    expect(next.view.setup?.picked.p1).toBe(false);
    controller.applyServerMessage(stateMessage(session, next));
    controller.applyServerMessage(rejected(first.intentId, 1));

    expect(controller.getLastRejection()).toBeNull();
    expect(connection.sent).toHaveLength(2);
    const retry = connection.sent[1]!;
    if (retry.type !== "intent") throw new Error("not an intent");
    expect(retry.intentId).toBe(first.intentId);
    expect(retry.expectedSeq).toBe(1);
    expect(retry.intent).toEqual(first.intent);
    expect(controller.getConnection().pendingIntentId).toBe(first.intentId);

    // The retry is accepted: the new snapshot settles p1's pick and clears pending.
    const applied = session.apply("p1", {
      intentId: retry.intentId,
      expectedSeq: retry.expectedSeq,
      intent: retry.intent,
    });
    expect(applied.ok).toBe(true);
    const after = session.snapshotFor("p1");
    expect(after.seq).toBe(2);
    expect(after.view.setup?.picked.p1).toBe(true);
    controller.applyServerMessage(stateMessage(session, after));
    expect(controller.getConnection().pendingIntentId).toBeNull();
    expect(controller.getState().seq).toBe(2);
  });

  it("suppresses the stale rejection without retrying when the new snapshot already has the pick", () => {
    const { session, connection, controller } = interactiveSetup();
    controller.dispatch({ type: "chooseBattlefield", seat: "p1", index: 0 });
    const first = connection.sent[0]!;
    if (first.type !== "intent") throw new Error("not an intent");

    // Our pick actually won the race: the new snapshot shows picked.p1 = true.
    const applied = session.apply("p1", {
      intentId: first.intentId,
      expectedSeq: first.expectedSeq,
      intent: first.intent,
    });
    expect(applied.ok).toBe(true);
    const next = session.snapshotFor("p1");
    expect(next.view.setup?.picked.p1).toBe(true);
    controller.applyServerMessage(stateMessage(session, next));
    controller.applyServerMessage(rejected(first.intentId, next.seq));

    expect(connection.sent).toHaveLength(1);
    expect(controller.getLastRejection()).toBeNull();
    expect(controller.getConnection().pendingIntentId).toBeNull();
    expect(controller.getState()).toBe(next.view);
  });

  it("never retries priority, pass, decision or turn intents on stale_seq", () => {
    const nonBattlefield: IntentInput[] = [
      { type: "passPriority", seat: "p1" },
      { type: "passFocus", seat: "p1" },
      { type: "endTurn", seat: "p1" },
      { type: "decide", seat: "p1", decisionId: "decision-1", answer: true },
    ];
    for (const intent of nonBattlefield) {
      const { session, connection, controller } = interactiveSetup();
      controller.dispatch(intent);
      const first = connection.sent[0]!;
      if (first.type !== "intent") throw new Error("not an intent");
      chooseBattlefield(session, "p2", 0);
      const next = session.snapshotFor("p1");
      controller.applyServerMessage(stateMessage(session, next));
      controller.applyServerMessage(rejected(first.intentId, next.seq));
      expect(connection.sent, `${intent.type} must not be retried`).toHaveLength(1);
      expect(controller.getLastRejection()).toBeNull();
    }
  });

  it("does not retry a chooseBattlefield rejection that belongs to another intent id", () => {
    const { session, connection, controller } = interactiveSetup();
    controller.dispatch({ type: "chooseBattlefield", seat: "p1", index: 2 });
    chooseBattlefield(session, "p2", 0);
    const next = session.snapshotFor("p1");
    controller.applyServerMessage(stateMessage(session, next));
    controller.applyServerMessage(rejected("some-other-intent", next.seq));
    expect(connection.sent).toHaveLength(1);
    expect(controller.getLastRejection()).toBeNull();
  });

  it("does not retry when the connection is offline", () => {
    const { session, connection, controller } = interactiveSetup();
    controller.dispatch({ type: "chooseBattlefield", seat: "p1", index: 0 });
    chooseBattlefield(session, "p2", 0);
    const next = session.snapshotFor("p1");
    controller.applyServerMessage(stateMessage(session, next));
    connection.status = "reconnecting";
    const first = connection.sent[0]!;
    if (first.type !== "intent") throw new Error("not an intent");
    controller.applyServerMessage(rejected(first.intentId, next.seq));
    expect(connection.sent).toHaveLength(1);
    expect(controller.getConnection().pendingIntentId).toBeNull();
  });

  it("retries a simultaneous mulligan on stale_seq while the seat is still pending (#1030)", () => {
    const { session, snapshot, connection, controller } = atMulligan();
    const cardIds = snapshot.view.players.p1.hand.slice(0, 2);
    expect(controller.dispatch({ type: "mulligan", seat: "p1", cardIds })).toEqual({
      ok: true,
      queued: true,
    });
    const first = connection.sent[0]!;
    if (first.type !== "intent") throw new Error("not an intent");
    expect(first.expectedSeq).toBe(snapshot.seq);

    // The opponent locks in first: the server advances a seq and p1 is still pending.
    const opponent = session.apply("p2", {
      intentId: "p2-m",
      expectedSeq: session.state.seq,
      intent: { type: "mulligan", seat: "p2", cardIds: [] },
    });
    expect(opponent.ok).toBe(true);
    const next = session.snapshotFor("p1");
    expect(next.view.turn.phase).toBe("mulligan");
    expect(next.view.turn.mulliganPending).toEqual({ p1: true, p2: false });
    controller.applyServerMessage(stateMessage(session, next));
    controller.applyServerMessage(rejected(first.intentId, next.seq));

    expect(controller.getLastRejection()).toBeNull();
    expect(connection.sent).toHaveLength(2);
    const retry = connection.sent[1]!;
    if (retry.type !== "intent") throw new Error("not an intent");
    expect(retry.intentId).toBe(first.intentId);
    expect(retry.expectedSeq).toBe(next.seq);
    expect(retry.intent).toEqual(first.intent);

    const applied = session.apply("p1", {
      intentId: retry.intentId,
      expectedSeq: retry.expectedSeq,
      intent: retry.intent,
    });
    expect(applied.ok).toBe(true);
    const after = session.snapshotFor("p1");
    expect(after.view.turn.phase).toBe("ready");
    controller.applyServerMessage(stateMessage(session, after));
    expect(controller.getConnection().pendingIntentId).toBeNull();
    expect(controller.getLastRejection()).toBeNull();
  });

  it("swallows a stale mulligan rejection when the new snapshot already has the choice", () => {
    const { session, snapshot, connection, controller } = atMulligan();
    const cardIds = snapshot.view.players.p1.hand.slice(0, 1);
    controller.dispatch({ type: "mulligan", seat: "p1", cardIds });
    const first = connection.sent[0]!;
    if (first.type !== "intent") throw new Error("not an intent");
    const applied = session.apply("p1", {
      intentId: first.intentId,
      expectedSeq: first.expectedSeq,
      intent: first.intent,
    });
    expect(applied.ok).toBe(true);
    const next = session.snapshotFor("p1");
    expect(next.view.turn.mulliganPending).toEqual({ p1: false, p2: true });
    controller.applyServerMessage(stateMessage(session, next));
    controller.applyServerMessage(rejected(first.intentId, next.seq));
    expect(connection.sent).toHaveLength(1);
    expect(controller.getLastRejection()).toBeNull();
    expect(controller.getConnection().pendingIntentId).toBeNull();
  });
});
