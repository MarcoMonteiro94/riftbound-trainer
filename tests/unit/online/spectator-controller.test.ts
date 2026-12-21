// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardInstanceId, IntentInput, Seat } from "@/lib/sim/engine";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import {
  MatchSession,
  PROTOCOL_VERSION,
  type ClientMessage,
  type MatchSnapshot,
  type RoomView,
  type ServerMessage,
} from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";
import { createSpectatorMatchController } from "@/lib/sim/client/online/spectator-controller";
import { OnlineWatchView } from "@/app/online/online-watch";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const V = PROTOCOL_VERSION;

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

function spectatorSnapshot(session: MatchSession): MatchSnapshot {
  return session.snapshotForSpectator();
}

function stateMessageFor(
  session: MatchSession,
  snapshot: MatchSnapshot,
  intent: IntentInput,
  intentId: string,
): { readonly message: Extract<ServerMessage, { type: "state" }>; readonly next: MatchSnapshot } {
  const applied = session.apply("p1", {
    intentId,
    expectedSeq: snapshot.seq,
    intent,
  });
  expect(applied.ok).toBe(true);
  const next = session.snapshotForSpectator();
  return {
    next,
    message: {
      type: "state",
      v: V,
      matchId: next.matchId,
      seq: next.seq,
      view: next.view,
      legal: [],
      defsAdded: {},
      entry: session.entryForSpectator(snapshot.log.length),
      clocks: next.clocks,
      presence: next.presence,
      rematch: next.rematch,
    },
  };
}

describe("spectator match controller", () => {
  it("is read-only: empty legal, no seat view, dispatch/undo/redo rejected without sending", () => {
    const session = scenarioSession("incinerate");
    const initial = spectatorSnapshot(session);
    const connection = new FakeConnection();
    const controller = createSpectatorMatchController({ connection, initial });

    expect(controller.spectator).toBe(true);
    expect(controller.legalIntents("p1")).toEqual([]);
    expect(controller.legalIntents("p2")).toEqual([]);
    // The spectator view is the same for both seats (no seat projection).
    const view = controller.getView("p1");
    expect(controller.getView("p2")).toBe(view);
    expect(controller.getSpectatorView()).toBe(view);
    expect(controller.getState()).toBe(initial.view);
    // #929: the open watch snapshot shows both hands with real cards.
    for (const seat of ["p1", "p2"] as const) {
      const hand = view.players[seat].hand;
      expect(hand.length).toBeGreaterThan(0);
      for (const id of hand) {
        expect(id).toMatch(/^c\d+$/);
        expect(view.cards[id as CardInstanceId]?.defId).not.toBe("__hidden__");
        expect(view.cards[id as CardInstanceId]?.defId).toBeDefined();
      }
    }

    const version = controller.getVersion();
    const before = controller.getSpectatorView();
    const dispatch = controller.dispatch({ type: "concede", seat: "p1" });
    expect(dispatch.ok).toBe(false);
    expect(controller.check({ type: "concede", seat: "p1" }).ok).toBe(false);
    expect(connection.sent).toEqual([]);
    expect(controller.getVersion()).toBe(version);
    expect(controller.getSpectatorView()).toBe(before);

    expect(controller.undo()).toBe(false);
    expect(controller.redo()).toBe(false);
    expect(controller.canUndo()).toBe(false);
    expect(controller.canRedo()).toBe(false);
    expect(controller.goToStep(0)).toBe(false);
    expect(controller.getHistory()).toEqual({ steps: [], position: 0, total: 0 });
    expect(controller.exportHistory()).toEqual({ intents: [], applied: 0 });
    expect(controller.getLastRejection()).toBeNull();
    expect(controller.getLastLocalIntent()).toBeNull();
    controller.requestRematch();
    expect(connection.sent).toEqual([]);
  });

  it("applies server state/presence/rematch/matchStart updates only for the current match", () => {
    const session = scenarioSession("incinerate");
    const initial = spectatorSnapshot(session);
    const connection = new FakeConnection();
    const onSnapshot = vi.fn();
    const controller = createSpectatorMatchController({ connection, initial, onSnapshot });
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);

    const legal = session.legalFor("p1");
    expect(legal.length).toBeGreaterThan(0);
    const { message, next } = stateMessageFor(session, initial, legal[0]!, "spectator-state-1");
    controller.applyServerMessage(message);

    expect(controller.getSpectatorView()).toEqual(next.view);
    expect(controller.getSpectatorView().seq).toBe(next.seq);
    expect(controller.getLog()).toHaveLength(next.log.length);
    expect(controller.legalIntents("p1")).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    // Duplicate/older seq is ignored.
    controller.applyServerMessage(message);
    expect(listener).toHaveBeenCalledTimes(1);

    const presence = {
      seats: {
        p1: { connected: false, name: "Ana" },
        p2: { connected: true, name: "Bia" },
      },
      spectators: 2,
    };
    controller.applyServerMessage({ type: "presence", v: V, presence });
    expect(controller.getPresence()).toEqual(presence);
    const clocks = {
      actionDeadlineAt: { p1: 2_000 },
      disconnectDeadlineAt: { p2: 3_000 },
    };
    controller.applyServerMessage({ type: "clocks", v: V, clocks });
    expect(controller.getClocks()).toEqual(clocks);
    const rematch = { status: "waiting" as const, votes: ["p1" as Seat] };
    controller.applyServerMessage({ type: "rematch", v: V, rematch });
    expect(controller.getRematch()).toEqual(rematch);

    // A state frame for another match does not touch the current snapshot.
    const staleView = controller.getSpectatorView();
    controller.applyServerMessage({
      ...message,
      matchId: "another-match",
      seq: next.seq + 5,
    });
    expect(controller.getSpectatorView()).toBe(staleView);

    // A new match (rematch) replaces the snapshot and log.
    const otherSession = MatchSession.fromConfig(
      SCENARIOS.incinerate.config,
      SCENARIOS.incinerate.defs,
      undefined,
      { initialIntents: SCENARIOS.incinerate.intents, matchId: "match-rematch" },
    );
    const other = spectatorSnapshot(otherSession);
    controller.applyServerMessage({ type: "matchStart", v: V, snapshot: other });
    expect(controller.getSpectatorView()).toEqual(other.view);
    expect(controller.getLog()).toHaveLength(other.log.length);
    unsubscribe();
  });
});

describe("OnlineWatchView component", () => {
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

  const ROOM: RoomView = {
    code: "WATCH234",
    hostSeat: "p1",
    status: "playing",
    seed: 7,
    seats: {
      p1: { seat: "p1", name: "Ana", connected: true, ready: true },
      p2: { seat: "p2", name: "Bia", connected: true, ready: true },
    },
    matchId: "match-1",
    rematch: { status: "idle", votes: [] },
    spectatorCount: 1,
    canSpectate: true,
    practice: false,
    mode: "casual",
  };

  it("shows 'Match not started yet' in lobby without board or action controls", () => {
    act(() =>
      root.render(
        createElement(OnlineWatchView, {
          code: ROOM.code,
          room: { ...ROOM, status: "lobby", matchId: null },
          controller: null,
          connection: "connected",
        }),
      ),
    );
    expect(container.querySelector('[data-testid="online-watch-lobby"]')).not.toBeNull();
    expect(container.textContent).toContain("Match not started yet");
    expect(container.querySelector('[data-testid="spectator-table"]')).toBeNull();
    expect(container.querySelector('[data-testid="play-action"]')).toBeNull();
    expect(container.querySelector('[data-testid="online-rematch"]')).toBeNull();
  });

  it("renders the read-only neutral board and log without own hand or action controls", () => {
    const session = scenarioSession("incinerate");
    const snapshot = spectatorSnapshot(session);
    const controller = createSpectatorMatchController({
      connection: new FakeConnection(),
      initial: snapshot,
    });
    act(() =>
      root.render(
        createElement(OnlineWatchView, {
          code: ROOM.code,
          room: ROOM,
          controller,
          connection: "connected",
        }),
      ),
    );
    const watch = container.querySelector('[data-testid="online-watch"]')!;
    expect(watch).not.toBeNull();
    expect(watch.getAttribute("data-seq")).toBe(String(snapshot.view.seq));
    expect(container.querySelector('[data-testid="spectator-table"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="spectator-player-p1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="spectator-player-p2"]')).not.toBeNull();
    expect(container.textContent).toContain("Player 1");
    expect(container.textContent).toContain("Player 2");
    expect(container.textContent).not.toMatch(/\bYou\b/);
    expect(container.textContent).not.toMatch(/\bYour\b/);
    expect(container.textContent).not.toMatch(/\bOpponent\b/);

    // The real match board, not the old column summary: table, player sides,
    // battlefields, runes and piles.
    const board = container.querySelector('[data-testid="spectator-table"]')!;
    expect(board.querySelector('[data-testid="table"]')).not.toBeNull();
    expect(board.querySelector('[data-area="you"]')).not.toBeNull();
    expect(board.querySelector('[data-area="opponent"]')).not.toBeNull();
    expect(board.querySelector('[data-area="battlefields"]')).not.toBeNull();
    expect(board.querySelectorAll('[data-area="battlefield"]').length).toBeGreaterThan(0);
    expect(board.querySelector('[aria-label="Player 1: Runes"]')).not.toBeNull();
    expect(board.querySelector('[aria-label="Player 2: Runes"]')).not.toBeNull();
    expect(
      board.querySelector('[data-testid="spectator-player-p1"] [data-pile="main-deck"]'),
    ).not.toBeNull();

    // Both open hands are legible, with no action/Concede/Setup/Undo/Rematch controls.
    const p1Hand = container.querySelector('[data-area="hand"]');
    const p2Hand = container.querySelector('[data-area="opponent-hand"]');
    expect(p1Hand).not.toBeNull();
    expect(p2Hand).not.toBeNull();
    expect(p1Hand!.querySelectorAll("li").length).toBeGreaterThan(0);
    expect(p2Hand!.querySelectorAll("li").length).toBeGreaterThan(0);
    expect(container.querySelector('[aria-label="Cards in Player 1\'s hand"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Cards in Player 2\'s hand"]')).not.toBeNull();
    for (const testId of [
      "play-action",
      "setup-toggle",
      "undo-redo",
      "online-rematch",
      "game-result",
      "match-header",
    ]) {
      expect(container.querySelector(`[data-testid="${testId}"]`), testId).toBeNull();
    }
    const boardButtons = [...container.querySelectorAll('[data-testid="spectator-table"] button')];
    for (const button of boardButtons) {
      expect(button.getAttribute("aria-label") ?? "").toMatch(/^(View |Preview )/);
    }
    expect(container.querySelector('[data-testid="turn-log"]')).not.toBeNull();
  });

  it("renders and updates seat clocks from clocks frames on the watch board", () => {
    const session = scenarioSession("incinerate");
    const controller = createSpectatorMatchController({
      connection: new FakeConnection(),
      initial: spectatorSnapshot(session),
    });
    act(() =>
      root.render(
        createElement(OnlineWatchView, {
          code: ROOM.code,
          room: ROOM,
          controller,
          connection: "connected",
        }),
      ),
    );
    expect(container.querySelectorAll('[data-testid="player-clock"]')).toHaveLength(0);

    const now = Date.now();
    act(() =>
      controller.applyServerMessage({
        type: "clocks",
        v: V,
        clocks: {
          actionDeadlineAt: { p1: now + 90_000 },
          disconnectDeadlineAt: { p2: now + 4_000 },
        },
      }),
    );
    const clockText = (side: "you" | "opponent") =>
      container.querySelector(`[data-testid="player-plate-${side}"] [data-testid="player-clock"]`)
        ?.textContent ?? "";
    expect(container.querySelectorAll('[data-testid="player-clock"]')).toHaveLength(2);
    const secondsOf = (side: "you" | "opponent") => {
      const [minutesText, secondsText] = clockText(side).split(":");
      return Number(minutesText) * 60 + Number(secondsText);
    };
    expect(secondsOf("you")).toBeGreaterThan(80);
    expect(secondsOf("opponent")).toBeLessThanOrEqual(5);
  });

  it("shows the final result neutrally when the match is finished", () => {
    const session = scenarioSession("incinerate");
    const initial = spectatorSnapshot(session);
    const applied = session.apply("p1", {
      intentId: "concede-p1",
      expectedSeq: initial.seq,
      intent: { type: "concede", seat: "p1" },
    });
    expect(applied.ok).toBe(true);
    const finished = spectatorSnapshot(session);
    const controller = createSpectatorMatchController({
      connection: new FakeConnection(),
      initial: finished,
    });
    act(() =>
      root.render(
        createElement(OnlineWatchView, {
          code: ROOM.code,
          room: { ...ROOM, status: "finished" },
          controller,
          connection: "connected",
        }),
      ),
    );
    const result = container.querySelector('[data-testid="watch-result"]');
    expect(result).not.toBeNull();
    expect(result?.getAttribute("data-outcome")).toBe("p2");
    expect(result?.textContent).toContain("Player 2 wins");
    expect(result?.textContent).toContain("Player 1 conceded.");
    expect(container.textContent).not.toMatch(/\bYou\b/);
  });

  it("shows the error instead of a stale lobby when the room closed (#1130)", () => {
    act(() =>
      root.render(
        createElement(OnlineWatchView, {
          code: ROOM.code,
          room: { ...ROOM, status: "lobby", matchId: null },
          controller: null,
          connection: "connected",
          error: `Room ${ROOM.code} was not found`,
        }),
      ),
    );
    expect(container.querySelector('[data-testid="online-watch-lobby"]')).toBeNull();
    const error = container.querySelector('[data-testid="online-watch-error"]');
    expect(error).not.toBeNull();
    expect(error?.querySelector('[role="alert"]')?.textContent).toBe(
      `Room ${ROOM.code} was not found`,
    );
    expect(container.querySelector('[data-testid="online-watch"]')).toBeNull();
  });

  it("shows the error instead of a stale live board after a previous snapshot (#1130)", () => {
    const session = scenarioSession("incinerate");
    const controller = createSpectatorMatchController({
      connection: new FakeConnection(),
      initial: spectatorSnapshot(session),
    });
    act(() =>
      root.render(
        createElement(OnlineWatchView, {
          code: ROOM.code,
          room: ROOM,
          controller,
          connection: "connected",
          error: `Room ${ROOM.code} was not found`,
        }),
      ),
    );
    expect(container.querySelector('[data-testid="spectator-table"]')).toBeNull();
    expect(container.querySelector('[data-testid="online-watch-error"]')).not.toBeNull();
  });

  it("treats a closed room view as an error even before the error message arrives (#1130)", () => {
    act(() =>
      root.render(
        createElement(OnlineWatchView, {
          code: ROOM.code,
          room: { ...ROOM, status: "closed", matchId: null },
          controller: null,
          connection: "connected",
        }),
      ),
    );
    expect(container.querySelector('[data-testid="online-watch-lobby"]')).toBeNull();
    const error = container.querySelector('[data-testid="online-watch-error"]');
    expect(error).not.toBeNull();
    expect(error?.textContent).toContain(`Room ${ROOM.code} is closed`);
  });

  it("clears the error when a welcome arrives on reconnect", () => {
    act(() =>
      root.render(
        createElement(OnlineWatchView, {
          code: ROOM.code,
          room: { ...ROOM, status: "lobby", matchId: null },
          controller: null,
          connection: "connected",
          error: null,
        }),
      ),
    );
    expect(container.querySelector('[data-testid="online-watch-error"]')).toBeNull();
    expect(container.querySelector('[data-testid="online-watch-lobby"]')).not.toBeNull();
  });
});
