// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Seat } from "@/lib/sim/engine";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import { createRemoteMatchController } from "@/lib/sim/client";
import {
  MatchSession,
  PROTOCOL_VERSION,
  type ClientMessage,
  type RoomView,
} from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";
import { OnlineTable } from "@/app/online/online-table";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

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

function room(practice: boolean): RoomView {
  return {
    code: "ROOM2345",
    hostSeat: "p1",
    status: "playing",
    seed: 31,
    seats: {
      p1: { seat: "p1", name: "Ana", connected: true, ready: true },
      p2: { seat: "p2", name: "Bia", connected: true, ready: true },
    },
    matchId: "match-x",
    rematch: { status: "idle", votes: [] },
    spectatorCount: 0,
    canSpectate: false,
    practice,
    mode: "casual",
  };
}

function setup(practice: boolean) {
  const session = scenarioSession("incinerate");
  const connection = new FakeConnection();
  const snapshot = session.snapshotFor("p1", { practice });
  const controller = createRemoteMatchController({
    connection,
    roomCode: "ROOM2345",
    seat: "p1" as Seat,
    initial: snapshot,
  });
  act(() =>
    root.render(
      <OnlineTable
        controller={controller}
        seat="p1"
        room={room(practice)}
        connection="connected"
        onLeaveRoom={() => undefined}
      />,
    ),
  );
  return { session, connection, snapshot, controller };
}

describe("OnlineTable practice room Undo/Redo", () => {
  it("mostra Undo/Redo, envia os pedidos ao servidor e aplica o stateSync", () => {
    const { session, connection, snapshot, controller } = setup(true);
    const undo = () => container.querySelector<HTMLButtonElement>('button[aria-label="Undo"]')!;
    const redo = () => container.querySelector<HTMLButtonElement>('button[aria-label="Redo"]')!;
    expect(container.querySelector('[data-testid="undo-redo"]')).not.toBeNull();
    expect(undo().disabled).toBe(true);
    expect(redo().disabled).toBe(true);

    // Apply one action through the authoritative session and sync its state frame.
    const play = session.legalFor("p1").find((intent) => intent.type === "playCard")!;
    const applied = session.apply("p1", {
      intentId: "ui-play-1",
      expectedSeq: snapshot.seq,
      intent: play,
    });
    expect(applied.ok).toBe(true);
    const afterPlay = session.snapshotFor("p1", { practice: true });
    act(() =>
      controller.applyServerMessage({
        type: "stateSync",
        v: PROTOCOL_VERSION,
        snapshot: afterPlay,
      }),
    );
    expect(undo().disabled).toBe(false);
    expect(redo().disabled).toBe(true);

    act(() => undo().click());
    expect(connection.sent).toHaveLength(1);
    const undoMsg = connection.sent[0]!;
    expect(undoMsg).toMatchObject({
      type: "undo",
      v: PROTOCOL_VERSION,
      expectedSeq: afterPlay.seq,
    });
    if (undoMsg.type !== "undo") throw new Error("not undo");
    // A second click before the server answers does not send another undo.
    act(() => undo().click());
    expect(connection.sent).toHaveLength(1);

    const undone = session.undo({ intentId: undoMsg.intentId, expectedSeq: afterPlay.seq });
    expect(undone.ok).toBe(true);
    const afterUndo = session.snapshotFor("p1", { practice: true });
    act(() =>
      controller.applyServerMessage({
        type: "stateSync",
        v: PROTOCOL_VERSION,
        snapshot: afterUndo,
      }),
    );
    expect(controller.getView("p1")).toEqual(snapshot.view);
    expect(undo().disabled).toBe(true);
    expect(redo().disabled).toBe(false);

    act(() => redo().click());
    expect(connection.sent).toHaveLength(2);
    const redoMsg = connection.sent[1]!;
    expect(redoMsg).toMatchObject({
      type: "redo",
      v: PROTOCOL_VERSION,
      expectedSeq: afterUndo.seq,
    });
    if (redoMsg.type !== "redo") throw new Error("not redo");
    expect(redoMsg.expectedSeq).toBeGreaterThan(afterPlay.seq);
    expect(redoMsg.intentId).not.toBe(undoMsg.intentId);

    const redone = session.redo({ intentId: redoMsg.intentId, expectedSeq: afterUndo.seq });
    expect(redone.ok).toBe(true);
    const afterRedo = session.snapshotFor("p1", { practice: true });
    act(() =>
      controller.applyServerMessage({
        type: "stateSync",
        v: PROTOCOL_VERSION,
        snapshot: afterRedo,
      }),
    );
    expect(controller.getView("p1")).toEqual(afterPlay.view);
    expect(redo().disabled).toBe(true);
    expect(undo().disabled).toBe(false);

    // Desktop shortcut Ctrl+Z sends the same undo request.
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }),
      );
    });
    expect(connection.sent).toHaveLength(3);
    expect(connection.sent[2]).toMatchObject({
      type: "undo",
      expectedSeq: afterRedo.seq,
    });
  });

  it("não mostra nem envia Undo/Redo numa sala normal", () => {
    const { connection, controller } = setup(false);
    expect(container.querySelector('[data-testid="undo-redo"]')).toBeNull();
    expect(container.querySelector('[aria-label="Board undo"]')).toBeNull();
    expect(controller.canUndo()).toBe(false);
    expect(controller.canRedo()).toBe(false);
    expect(controller.undo()).toBe(false);
    expect(controller.redo()).toBe(false);
    expect(connection.sent).toEqual([]);
  });
});
