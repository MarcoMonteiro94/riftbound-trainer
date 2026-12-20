// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Seat } from "@/lib/sim/engine";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import { createRemoteMatchController } from "@/lib/sim/client";
import {
  MatchSession,
  PROTOCOL_VERSION,
  type ClientMessage,
  type MatchClocks,
  type PresenceView,
  type RematchView,
  type RoomView,
  type ServerMessage,
} from "@/lib/sim/online";
import type { ConnectionStatus, OnlineConnection } from "@/lib/sim/online/connection";
import { MatchProvider } from "@/lib/sim/client/react";
import { OnlineTable } from "@/app/online/online-table";
import { OnlineRoomPanel } from "@/app/online/online-room-panel";
import { MatchLifecycle } from "@/app/practice/match-lifecycle";
import { PlayTable } from "@/components/table/PlayTable";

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

const other = (seat: Seat): Seat => (seat === "p1" ? "p2" : "p1");

function scenarioSession(id: keyof typeof SCENARIOS): MatchSession {
  const scenario = SCENARIOS[id];
  return MatchSession.fromConfig(scenario.config, scenario.defs, undefined, {
    initialIntents: scenario.intents,
  });
}

const ROOM: RoomView = {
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
  practice: false,
  mode: "casual",
};

describe("MatchTable online", () => {
  it("hides hot-seat/undo/bot/practice controls and shows room panel, banner, name and clock", () => {
    const session = scenarioSession("incinerate");
    const clocks: MatchClocks = {
      actionDeadlineAt: { p1: Date.now() + 125_000, p2: Date.now() + 90_000 },
      disconnectDeadlineAt: {},
    };
    const presence: PresenceView = {
      seats: {
        p1: { connected: true, name: "Ana" },
        p2: { connected: true, name: "Bia" },
      },
      spectators: 0,
    };
    const snapshot = session.snapshotFor("p1", { clocks, presence });
    const connection = new FakeConnection();
    const controller = createRemoteMatchController({
      connection,
      roomCode: ROOM.code,
      seat: "p1",
      initial: snapshot,
    });
    act(() =>
      root.render(
        <OnlineTable
          controller={controller}
          seat="p1"
          room={ROOM}
          connection="reconnecting"
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    expect(container.querySelector('[data-testid="match-table"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="switch-seat"]')).toBeNull();
    expect(container.querySelector('[data-testid="undo-redo"]')).toBeNull();
    expect(container.querySelector('[data-testid="bot-status"]')).toBeNull();
    expect(container.textContent).not.toContain("Hot-seat");
    expect(container.textContent).not.toContain("Bot difficulty");
    expect(container.querySelector("h1")?.textContent).toBe("Online");
    const banner = container.querySelector('[data-testid="online-connection-banner"]');
    expect(banner?.textContent).toBe("Reconnecting…");

    const opponentPlate = container.querySelector('[data-testid="player-plate-opponent"]');
    expect(opponentPlate?.textContent).toContain("Bia");
    const clocksShown = container.querySelectorAll('[data-testid="player-clock"]');
    expect(clocksShown).toHaveLength(2);
    for (const clock of clocksShown) expect(clock.textContent).toMatch(/^\d+:\d{2}$/);

    const setup = container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!;
    act(() => setup.click());
    const panel = container.querySelector('[data-testid="online-room-panel"]');
    expect(panel?.textContent).toContain("ROOM2345");
    expect(container.textContent).toContain("Copy invite link");
    expect(panel?.querySelector('[data-testid="online-rematch"]')).toBeNull();
    expect(panel?.querySelector('[data-testid="online-leave"]')).not.toBeNull();
    expect(container.querySelector('[data-panel-section="practice"]')).toBeNull();
  });
});

describe("OnlineRoomPanel", () => {
  it("offers the rematch vote only when the room is finished", () => {
    const onRematch = vi.fn();
    const finished: RoomView = { ...ROOM, status: "finished" };
    act(() =>
      root.render(
        <OnlineRoomPanel
          room={finished}
          seat="p1"
          opponentName="Bia"
          inviteUrl="http://localhost/online/room/ROOM2345"
          rematch={{ status: "idle", votes: [] }}
          onRematch={onRematch}
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    const rematch = container.querySelector<HTMLButtonElement>(
      '[data-testid="online-room-panel"] [data-testid="online-rematch"]',
    );
    expect(rematch).not.toBeNull();
    act(() => rematch!.click());
    expect(onRematch).toHaveBeenCalledTimes(1);
  });
});

describe("MatchLifecycle online", () => {
  it("waits for the remote mulligan without projecting the opponent's view", () => {
    const session = scenarioSession("opening");
    const state = session.state;
    const deciding = state.turn.mulliganSeat;
    expect(deciding).not.toBeNull();
    const viewer = other(deciding!);
    const snapshot = session.snapshotFor(viewer);
    const connection = new FakeConnection();
    const controller = createRemoteMatchController({
      connection,
      roomCode: ROOM.code,
      seat: viewer,
      initial: snapshot,
    });
    expect(() => controller.getView(deciding!)).toThrow();
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchLifecycle seat={viewer} remoteSeat={deciding ?? undefined} />
        </MatchProvider>,
      ),
    );
    const waiting = container.querySelector('[data-testid="remote-mulligan"]');
    expect(waiting?.textContent).toContain("Waiting for Opponent to choose their mulligan…");
    expect(container.querySelector('[data-testid="mulligan"]')).toBeNull();
  });

  it("shows online result actions with rematch votes and leave room", () => {
    const session = scenarioSession("opening");
    const applied = session.apply("p2", {
      intentId: "concede-1",
      expectedSeq: session.state.seq,
      intent: { type: "concede", seat: "p2" },
    });
    expect(applied.ok).toBe(true);
    const snapshot = session.snapshotFor("p1");
    expect(snapshot.view.status.kind).toBe("finished");
    const rematch: RematchView = { status: "waiting", votes: ["p2"] };
    const onRematch = vi.fn();
    const onLeaveRoom = vi.fn();
    const connection = new FakeConnection();
    const controller = createRemoteMatchController({
      connection,
      roomCode: ROOM.code,
      seat: "p1",
      initial: { ...snapshot, rematch },
    });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchLifecycle seat="p1" remoteSeat="p2" online={{ rematch, onRematch, onLeaveRoom }} />
        </MatchProvider>,
      ),
    );
    const result = container.querySelector('[data-testid="game-result"]');
    expect(result?.textContent).toContain("Opponent wants a rematch.");
    expect(result?.textContent).not.toContain("New game");
    expect(result?.textContent).not.toContain("Replay same shuffle");
    expect(result?.textContent).not.toContain("Change deck");
    const rematchButton = container.querySelector<HTMLButtonElement>(
      '[data-testid="game-result"] [data-testid="online-rematch"]',
    )!;
    expect(rematchButton.disabled).toBe(false);
    act(() => rematchButton.click());
    expect(onRematch).toHaveBeenCalledTimes(1);
    const leave = container.querySelector<HTMLButtonElement>('[data-testid="online-leave"]')!;
    act(() => leave.click());
    expect(onLeaveRoom).toHaveBeenCalledTimes(1);
  });

  it("disables Rematch after voting and waits for the opponent", () => {
    const session = scenarioSession("opening");
    session.apply("p2", {
      intentId: "concede-1",
      expectedSeq: session.state.seq,
      intent: { type: "concede", seat: "p2" },
    });
    const snapshot = session.snapshotFor("p1");
    const rematch: RematchView = { status: "idle", votes: ["p1"] };
    const controller = createRemoteMatchController({
      connection: new FakeConnection(),
      roomCode: ROOM.code,
      seat: "p1",
      initial: { ...snapshot, rematch },
    });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchLifecycle
            seat="p1"
            remoteSeat="p2"
            online={{ rematch, onRematch: () => undefined, onLeaveRoom: () => undefined }}
          />
        </MatchProvider>,
      ),
    );
    const rematchButton = container.querySelector<HTMLButtonElement>(
      '[data-testid="game-result"] [data-testid="online-rematch"]',
    )!;
    expect(rematchButton.disabled).toBe(true);
    expect(rematchButton.textContent).toBe("Waiting for Opponent…");
  });

  it("shows the opponent left notice and re-enables Rematch when the vote was cancelled", () => {
    const session = scenarioSession("opening");
    session.apply("p2", {
      intentId: "concede-1",
      expectedSeq: session.state.seq,
      intent: { type: "concede", seat: "p2" },
    });
    const room: RoomView = {
      ...ROOM,
      status: "finished",
      seats: {
        p1: { seat: "p1", name: "Ana", connected: true, ready: true },
        p2: { seat: "p2", name: "Bia", connected: false, ready: true },
      },
    };
    const snapshot = session.snapshotFor("p1", {
      presence: {
        seats: {
          p1: { connected: true, name: "Ana" },
          p2: { connected: false, name: "Bia" },
        },
        spectators: 0,
      },
      rematch: { status: "idle", votes: [] },
    });
    const controller = createRemoteMatchController({
      connection: new FakeConnection(),
      roomCode: ROOM.code,
      seat: "p1",
      initial: snapshot,
    });
    act(() =>
      root.render(
        <OnlineTable
          controller={controller}
          seat="p1"
          room={room}
          connection="connected"
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    const result = container.querySelector('[data-testid="game-result"]');
    expect(result?.textContent).toContain("Bia left the room. The rematch was cancelled.");
    expect(result?.textContent).toContain("The result is final. Leave the room");
    const rematchButton = container.querySelector<HTMLButtonElement>(
      '[data-testid="game-result"] [data-testid="online-rematch"]',
    )!;
    expect(rematchButton.disabled).toBe(false);
    expect(rematchButton.textContent).toBe("Rematch");
  });
});

describe("PlayTable online queued intents", () => {
  it("sets targetSource when the queued play's decision arrives and offers no Cancel/undo", () => {
    const session = scenarioSession("incinerate");
    const snapshot = session.snapshotFor("p1");
    const connection = new FakeConnection();
    const controller = createRemoteMatchController({
      connection,
      roomCode: ROOM.code,
      seat: "p1",
      initial: snapshot,
    });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <PlayTable seat="p1" />
        </MatchProvider>,
      ),
    );
    const button = (name: string | RegExp) =>
      [...container.querySelectorAll<HTMLButtonElement>("button")].find((el) => {
        const label = el.getAttribute("aria-label") ?? "";
        const text = el.textContent ?? "";
        return typeof name === "string"
          ? label.startsWith(name) || text === name
          : name.test(label) || name.test(text);
      });
    act(() => button(/^Select Incinerate/)!.click());
    act(() => button("Confirm play")!.click());
    // The intent is queued; nothing changed locally yet.
    expect(container.querySelector('[data-testid="target-toast"]')).toBeNull();
    const sent = connection.sent.at(-1);
    expect(sent?.type).toBe("intent");
    if (sent?.type !== "intent") throw new Error("no intent sent");
    const applied = session.apply("p1", {
      intentId: sent.intentId,
      expectedSeq: sent.expectedSeq,
      intent: sent.intent,
    });
    expect(applied.ok).toBe(true);
    const next = session.snapshotFor("p1");
    expect(next.view.pendingDecision?.kind).toBe("chooseObjects");
    const message: Extract<ServerMessage, { type: "state" }> = {
      type: "state",
      v: PROTOCOL_VERSION,
      matchId: next.matchId,
      seq: next.seq,
      view: next.view,
      legal: next.legal,
      defsAdded: {},
      entry: next.log.at(-1)!,
      clocks: next.clocks,
      presence: next.presence,
      rematch: next.rematch,
    };
    act(() => controller.applyServerMessage(message));
    const toast = container.querySelector('[data-testid="target-toast"]');
    expect(toast?.textContent).toContain("Choose target from Incinerate");
    expect(
      [...toast!.querySelectorAll("button")].some(
        (el) => el.getAttribute("aria-label") === "Cancel",
      ),
    ).toBe(false);
    expect(controller.undo()).toBe(false);
    expect(controller.canUndo()).toBe(false);
  });
});
