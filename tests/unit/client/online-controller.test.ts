import { describe, expect, it, vi } from "vitest";
import type { IntentInput, Seat } from "@/lib/sim/engine";
import { projectState } from "@/lib/sim/engine";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import { createRemoteMatchController } from "@/lib/sim/client";
import {
  MatchSession,
  PROTOCOL_VERSION,
  type ClientMessage,
  type MatchClocks,
  type MatchSnapshot,
  type PresenceView,
  type RematchView,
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

function scenarioSession(id: keyof typeof SCENARIOS): MatchSession {
  const scenario = SCENARIOS[id];
  return MatchSession.fromConfig(scenario.config, scenario.defs, undefined, {
    initialIntents: scenario.intents,
  });
}

function stateMessage(
  session: MatchSession,
  seat: Seat,
  seqSnapshot: MatchSnapshot,
  clocks: MatchClocks = seqSnapshot.clocks,
  presence: PresenceView = seqSnapshot.presence,
  rematch: RematchView = seqSnapshot.rematch,
): Extract<ServerMessage, { type: "state" }> {
  const entry = seqSnapshot.log.at(-1)!;
  return {
    type: "state",
    v: PROTOCOL_VERSION,
    matchId: seqSnapshot.matchId,
    seq: seqSnapshot.seq,
    view: seqSnapshot.view,
    legal: seqSnapshot.legal,
    defsAdded: {},
    entry,
    clocks,
    presence,
    rematch,
  };
}

function setup(id: keyof typeof SCENARIOS = "incinerate", seat: Seat = "p1") {
  const session = scenarioSession(id);
  const snapshot = session.snapshotFor(seat);
  const connection = new FakeConnection();
  const onSnapshot = vi.fn();
  const controller = createRemoteMatchController({
    connection,
    roomCode: "ROOM2345",
    seat,
    initial: snapshot,
    onSnapshot,
  });
  return { session, snapshot, connection, controller, onSnapshot };
}

describe("RemoteMatchController", () => {
  it("exposes the seat view/defs/legal/log and never another seat's projection", () => {
    const { session, snapshot, controller } = setup("incinerate", "p1");
    expect(controller.online).toBe(true);
    expect(controller.viewer).toBe("p1");
    expect(controller.getState()).toBe(snapshot.view);
    expect(controller.getState()).toEqual(projectState(session.state, "p1"));
    expect(controller.getView("p1")).toBe(snapshot.view);
    expect(() => controller.getView("p2")).toThrow();
    expect(controller.legalIntents("p1")).toEqual(snapshot.legal);
    expect(controller.legalIntents("p2")).toEqual([]);
    expect(controller.defs).toEqual(snapshot.defs);
    const log = controller.getLog();
    expect(log).toHaveLength(snapshot.log.length);
    for (const [index, entry] of log.entries()) {
      expect(Object.keys(entry.intent).sort()).toEqual(["seat", "type"]);
      expect(entry.intent).toEqual(snapshot.log[index]!.intent);
      expect(entry.events).toEqual(snapshot.log[index]!.events);
      expect(entry.seen.p1).toEqual(snapshot.log[index]!.seen);
      expect(entry.seen.p2).toEqual({});
    }
  });

  it("applies a newer state snapshot and advances view/legal/log/seq", () => {
    const { session, snapshot, controller } = setup();
    const intent = snapshot.legal.find((legal) => legal.type === "playCard");
    expect(intent).toBeDefined();
    const result = session.apply("p1", {
      intentId: "remote-1",
      expectedSeq: snapshot.seq,
      intent: intent!,
    });
    expect(result.ok).toBe(true);
    const next = session.snapshotFor("p1");
    const listener = vi.fn();
    controller.subscribe(listener);
    controller.applyServerMessage(stateMessage(session, "p1", next));
    expect(controller.getState()).toBe(next.view);
    expect(controller.getState().seq).toBe(next.seq);
    expect(controller.legalIntents("p1")).toEqual(next.legal);
    expect(controller.getLog()).toHaveLength(next.log.length);
    expect(listener).toHaveBeenCalled();
  });

  it("ignores state messages with seq <= current", () => {
    const { session, snapshot, controller } = setup();
    const before = controller.getVersion();
    const stale = stateMessage(session, "p1", snapshot);
    controller.applyServerMessage(stale);
    expect(controller.getVersion()).toBe(before);
    expect(controller.getState()).toBe(snapshot.view);
    controller.applyServerMessage({ ...stale, seq: snapshot.seq - 1 });
    expect(controller.getVersion()).toBe(before);
  });

  it("returns offline when the connection is not connected or send fails", () => {
    const { connection, controller, snapshot } = setup();
    const intent = snapshot.legal[0]!;
    connection.status = "reconnecting";
    const offline = controller.dispatch(intent);
    expect(offline.ok).toBe(false);
    if (!offline.ok) expect(offline.error.code).toBe("offline");
    expect(connection.sent).toHaveLength(0);

    connection.status = "connected";
    connection.send = () => false;
    const failed = controller.dispatch(intent);
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error.code).toBe("offline");
  });

  it("queues an intent with intentId/expectedSeq and does not mutate the local view", () => {
    const { connection, controller, snapshot } = setup();
    const intent = snapshot.legal.find((legal) => legal.type === "playCard")!;
    const before = controller.getState();
    const result = controller.dispatch(intent);
    expect(result).toEqual({ ok: true, queued: true });
    expect(controller.getState()).toBe(before);
    expect(controller.getState().seq).toBe(snapshot.seq);
    expect(connection.sent).toHaveLength(1);
    const sent = connection.sent[0]!;
    expect(sent.type).toBe("intent");
    if (sent.type !== "intent") throw new Error("not an intent");
    expect(sent.v).toBe(PROTOCOL_VERSION);
    expect(typeof sent.intentId).toBe("string");
    expect(sent.intentId.length).toBeGreaterThan(0);
    expect(sent.expectedSeq).toBe(snapshot.seq);
    expect(sent.intent).toEqual(intent);
    expect(controller.getConnection()).toEqual({
      status: "connected",
      pendingIntentId: sent.intentId,
    });
    const last = controller.getLastLocalIntent();
    expect(last?.intentId).toBe(sent.intentId);
    expect(last?.intent).toEqual(intent);
    expect(typeof last?.sentAt).toBe("number");
  });

  it("turns a rejection into lastRejection and clears the pending intent", () => {
    const { connection, controller, snapshot } = setup();
    const result = controller.dispatch(snapshot.legal[0]!);
    expect(result.ok).toBe(true);
    const sent = connection.sent[0]!;
    if (sent.type !== "intent") throw new Error("not an intent");
    const listener = vi.fn();
    controller.subscribe(listener);
    controller.applyServerMessage({
      type: "rejected",
      v: PROTOCOL_VERSION,
      intentId: sent.intentId,
      code: "not_your_turn",
      message: "It is not your turn.",
      seq: snapshot.seq,
    });
    expect(controller.getLastRejection()).toEqual({
      nonce: 1,
      code: "not_your_turn",
      message: "It is not your turn.",
    });
    expect(controller.getConnection().pendingIntentId).toBeNull();
    expect(listener).toHaveBeenCalled();
  });

  it("suppresses a stale_seq rejection when the newer snapshot already arrived", () => {
    const { session, connection, controller, snapshot } = setup();
    controller.dispatch(snapshot.legal.find((legal) => legal.type === "playCard")!);
    const sent = connection.sent[0]!;
    if (sent.type !== "intent") throw new Error("not an intent");
    const applied = session.apply("p1", {
      intentId: sent.intentId,
      expectedSeq: sent.expectedSeq,
      intent: sent.intent,
    });
    expect(applied.ok).toBe(true);
    const next = session.snapshotFor("p1");
    controller.applyServerMessage(stateMessage(session, "p1", next));
    expect(controller.getState().seq).toBe(next.seq);
    controller.applyServerMessage({
      type: "rejected",
      v: PROTOCOL_VERSION,
      intentId: "second-click",
      code: "stale_seq",
      message: "Expected seq 0, but the game is at 1",
      seq: next.seq,
    });
    expect(controller.getLastRejection()).toBeNull();
    expect(controller.getConnection().pendingIntentId).toBeNull();
  });

  it("shows a stale_seq rejection when the snapshot is still behind", () => {
    const { connection, controller, snapshot } = setup();
    controller.dispatch(snapshot.legal[0]!);
    const sent = connection.sent[0]!;
    if (sent.type !== "intent") throw new Error("not an intent");
    controller.applyServerMessage({
      type: "rejected",
      v: PROTOCOL_VERSION,
      intentId: sent.intentId,
      code: "stale_seq",
      message: "Expected seq 0, but the game is at 1",
      seq: snapshot.seq + 1,
    });
    expect(controller.getLastRejection()?.code).toBe("stale_seq");
  });

  it("check never throws: legal intents pass, illegal ones fail and decide validates shape", () => {
    const { controller, snapshot } = setup("incinerate", "p1");
    const legal = snapshot.legal.find((intent) => intent.type === "playCard")!;
    expect(controller.check(legal)).toEqual({ ok: true });
    expect(
      controller.check({
        type: "endTurn",
        seat: "p1",
        expectedSeq: 0,
      }),
    ).toEqual({ ok: true });
    const illegal = controller.check({ type: "startGame", seat: "p1" });
    expect(illegal.ok).toBe(false);
    expect(() => controller.check({ type: "bogus" } as unknown as IntentInput)).not.toThrow();

    const decisionSetup = setup("decision-choose-objects", "p1");
    const pending = decisionSetup.controller.getView("p1").pendingDecision!;
    expect(pending.kind).toBe("chooseObjects");
    const badShape = decisionSetup.controller.check({
      type: "decide",
      seat: "p1",
      decisionId: pending.id,
      answer: 42,
    });
    expect(badShape.ok).toBe(false);
    const badOption = decisionSetup.controller.check({
      type: "decide",
      seat: "p1",
      decisionId: pending.id,
      answer: ["c-not-an-option"],
    });
    expect(badOption.ok).toBe(false);
    const goodOption = decisionSetup.controller.check({
      type: "decide",
      seat: "p1",
      decisionId: pending.id,
      answer: [pending.options[0]!],
    });
    expect(goodOption.ok).toBe(true);
    // A decision for another id is left to the server.
    expect(
      decisionSetup.controller.check({
        type: "decide",
        seat: "p1",
        decisionId: "other-decision",
        answer: 42,
      }),
    ).toEqual({ ok: true });
  });

  it("has no undo/redo/history/bot", () => {
    const { controller } = setup();
    expect(controller.canUndo()).toBe(false);
    expect(controller.canRedo()).toBe(false);
    expect(controller.undo()).toBe(false);
    expect(controller.redo()).toBe(false);
    expect(controller.goToStep(0)).toBe(false);
    expect(controller.getHistory()).toEqual({ steps: [], position: 0, total: 0 });
    expect(controller.exportHistory()).toEqual({ intents: [], applied: 0 });
    expect(controller.isBotThinking()).toBe(false);
    expect(controller.getBotDeadline()).toBeNull();
    expect(controller.getBotError()).toBeNull();
    const detach = controller.attachBot("p2", {
      choose: async () => ({ type: "concede", seat: "p2" }),
      cancel: () => undefined,
    });
    expect(typeof detach).toBe("function");
    detach();
    expect(controller.isBotThinking()).toBe(false);
    controller.retryBot();
    controller.setAutoResolveTriggers(true);
    expect(controller.getAutoResolveTriggers()).toBe(false);
    let scheduled = 0;
    controller.setAutoResolvePacer({
      schedule: () => {
        scheduled += 1;
        return () => undefined;
      },
    });
    expect(scheduled).toBe(0);
  });

  it("keeps clocks, presence and rematch from the server and sends rematch votes", () => {
    const { connection, controller, snapshot } = setup();
    const clocks: MatchClocks = {
      actionDeadlineAt: { p1: 2_000, p2: 3_000 },
      disconnectDeadlineAt: {},
    };
    const presence: PresenceView = {
      seats: {
        p1: { connected: true, name: "Ana" },
        p2: { connected: false, name: "Bia" },
      },
      spectators: 0,
    };
    const rematch: RematchView = { status: "waiting", votes: ["p2"] };
    controller.applyServerMessage({ type: "presence", v: PROTOCOL_VERSION, presence });
    controller.applyServerMessage({ type: "rematch", v: PROTOCOL_VERSION, rematch });
    expect(controller.getPresence()).toEqual(presence);
    expect(controller.getRematch()).toEqual(rematch);
    controller.applyServerMessage({
      type: "state",
      v: PROTOCOL_VERSION,
      matchId: snapshot.matchId,
      seq: snapshot.seq + 1,
      view: snapshot.view,
      legal: snapshot.legal,
      defsAdded: {},
      entry: snapshot.log.at(-1) ?? {
        intent: { type: "concede", seat: "p1" },
        events: [],
        seen: {},
      },
      clocks,
      presence,
      rematch,
    });
    expect(controller.getClocks()).toEqual(clocks);
    controller.requestRematch();
    expect(connection.sent.at(-1)).toEqual({
      type: "rematch",
      v: PROTOCOL_VERSION,
    });
  });

  it("applies clocks frames for presence changes without advancing the match seq", () => {
    const { controller, snapshot } = setup();
    const clocks: MatchClocks = {
      actionDeadlineAt: { p1: 2_000 },
      disconnectDeadlineAt: { p2: 3_000 },
    };
    const listener = vi.fn();
    controller.subscribe(listener);
    const before = controller.getState();
    controller.applyServerMessage({ type: "clocks", v: PROTOCOL_VERSION, clocks });
    expect(controller.getClocks()).toEqual(clocks);
    expect(controller.getState()).toBe(before);
    expect(controller.getState().seq).toBe(snapshot.seq);
    expect(listener).toHaveBeenCalled();
  });

  it("accepts welcome/matchStart snapshots and clears the pending intent on resume", () => {
    const { connection, controller, snapshot } = setup();
    controller.dispatch(snapshot.legal[0]!);
    expect(controller.getConnection().pendingIntentId).not.toBeNull();
    controller.applyServerMessage({
      type: "welcome",
      v: PROTOCOL_VERSION,
      role: "player",
      seat: "p1",
      roomCode: "ROOM2345",
      room: {
        code: "ROOM2345",
        hostSeat: "p1",
        status: "playing",
        seats: {
          p1: { seat: "p1", name: "Ana", connected: true, ready: true },
          p2: { seat: "p2", name: "Bia", connected: true, ready: true },
        },
        matchId: snapshot.matchId,
        rematch: { status: "idle", votes: [] },
        spectatorCount: 0,
        canSpectate: false,
        practice: false,
        mode: "casual",
      },
      snapshot: {
        ...snapshot,
        seq: snapshot.seq + 3,
        view: { ...snapshot.view, seq: snapshot.seq + 3 },
      },
    });
    expect(controller.getState().seq).toBe(snapshot.seq + 3);
    expect(controller.getConnection().pendingIntentId).toBeNull();
    expect(connection.sent).toHaveLength(1);

    const newMatch = {
      ...snapshot,
      matchId: "match-2",
      seq: 0,
      view: { ...snapshot.view, seq: 0 },
    };
    controller.applyServerMessage({
      type: "matchStart",
      v: PROTOCOL_VERSION,
      snapshot: newMatch,
    });
    expect(controller.getState()).toBe(newMatch.view);
    expect(controller.getState().seq).toBe(0);
  });
});
