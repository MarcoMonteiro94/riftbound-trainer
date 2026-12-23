// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
    // #1163: desktop notices live inside the side panel, never in a strip above the board.
    expect(
      container.querySelector('[data-area="panel"] [data-testid="online-notice-rail"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="match-table"] > [data-testid="online-notice-rail"]'),
    ).toBeNull();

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

  it("keeps a long opponent name complete in the scoreboard accessible name (#1275)", () => {
    const opponentName = "Bartholomew Maximilian";
    const session = scenarioSession("incinerate");
    const presence: PresenceView = {
      seats: {
        p1: { connected: true, name: "Ana" },
        p2: { connected: true, name: opponentName },
      },
      spectators: 0,
    };
    const snapshot = session.snapshotFor("p1", { presence });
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
          room={ROOM}
          connection="connected"
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    const score = container.querySelector('[data-testid="match-header"] [aria-label="Score"]');
    expect(score).not.toBeNull();
    const group = [...score!.querySelectorAll('[role="group"]')].find((entry) =>
      entry.getAttribute("aria-label")?.includes(opponentName),
    );
    expect(group?.getAttribute("aria-label")).toMatch(
      new RegExp(`^${opponentName}: \\d+ of \\d+ points$`),
    );
    expect(group?.textContent).toContain(opponentName);
    expect(score?.textContent).toContain("You");
    expect(score?.textContent).toContain("First to 8");
  });

  it("shows the replaced-seat error in the table and disables Concede and Menu on a closed connection", () => {
    const session = scenarioSession("incinerate");
    const snapshot = session.snapshotFor("p1");
    const connection = new FakeConnection();
    connection.status = "closed";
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
          connection="closed"
          error="This seat was opened in another tab."
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    const banner = container.querySelector('[data-testid="online-connection-banner"]');
    expect(banner?.textContent).toBe("Offline");
    expect(banner?.getAttribute("data-connection")).toBe("closed");
    const error = container.querySelector('[data-testid="online-room-error"]');
    expect(error?.getAttribute("role")).toBe("alert");
    expect(error?.textContent).toBe("This seat was opened in another tab.");
    const menu = container.querySelector<HTMLButtonElement>('[data-testid="match-menu-toggle"]')!;
    expect(menu.disabled).toBe(true);
    const concede = container.querySelector<HTMLButtonElement>(
      '[data-testid="match-header"] button[aria-label="Concede"]',
    )!;
    expect(concede.disabled).toBe(true);
    act(() => concede.click());
    expect(container.textContent).not.toContain("Concede game");
    const leave = container.querySelector<HTMLButtonElement>('[data-testid="board-leave"]')!;
    expect(leave.disabled).toBe(false);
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

  it("hides the rematch vote while the opponent is disconnected", () => {
    const finished: RoomView = { ...ROOM, status: "finished" };
    act(() =>
      root.render(
        <OnlineRoomPanel
          room={finished}
          seat="p1"
          opponentName="Bia"
          inviteUrl="http://localhost/online/room/ROOM2345"
          presence={{
            seats: {
              p1: { connected: true, name: "Ana" },
              p2: { connected: false, name: "Bia" },
            },
            spectators: 0,
          }}
          rematch={{ status: "idle", votes: [] }}
          onRematch={() => undefined}
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    expect(container.querySelector('[data-testid="online-rematch"]')).toBeNull();
  });
});

describe("MatchLifecycle online", () => {
  it("shows both prompts at once and waits for the remote mulligan after locking in (#1030)", () => {
    const session = scenarioSession("opening");
    expect(session.state.turn.mulliganPending).toEqual({ p1: true, p2: true });
    const viewer = "p1";
    const remote = "p2";
    const snapshot = session.snapshotFor(viewer);
    const connection = new FakeConnection();
    const controller = createRemoteMatchController({
      connection,
      roomCode: ROOM.code,
      seat: viewer,
      initial: snapshot,
    });
    expect(() => controller.getView(remote)).toThrow();
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchLifecycle seat={viewer} remoteSeat={remote} />
        </MatchProvider>,
      ),
    );
    // The viewer sees its own prompt immediately; the opponent is never projected.
    expect(container.querySelector('[data-testid="mulligan"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="remote-mulligan"]')).toBeNull();

    // p1 locks in while p2 has not answered: p1's swap stays hidden and it waits.
    const applied = session.apply(viewer, {
      intentId: "m-1",
      expectedSeq: session.state.seq,
      intent: { type: "mulligan", seat: viewer, cardIds: [] },
    });
    expect(applied.ok).toBe(true);
    expect(session.state.turn.phase).toBe("mulligan");
    expect(session.state.turn.mulliganPending).toEqual({ p1: false, p2: true });
    const locked = session.snapshotFor(viewer);
    const connection2 = new FakeConnection();
    const controller2 = createRemoteMatchController({
      connection: connection2,
      roomCode: ROOM.code,
      seat: viewer,
      initial: locked,
    });
    act(() =>
      root.render(
        <MatchProvider controller={controller2}>
          <MatchLifecycle seat={viewer} remoteSeat={remote} />
        </MatchProvider>,
      ),
    );
    const waiting = container.querySelector('[data-testid="remote-mulligan"]');
    expect(waiting?.textContent).toContain(
      "Your mulligan is locked in. Waiting for Opponent to choose their mulligan…",
    );
    expect(container.querySelector('[data-testid="mulligan"]')).toBeNull();
  });

  it("keeps the viewer's selection and prompt when the opponent locks in first (#1030)", () => {
    const session = scenarioSession("opening");
    const viewer = "p1";
    const remote = "p2";
    const connection = new FakeConnection();
    const controller = createRemoteMatchController({
      connection,
      roomCode: ROOM.code,
      seat: viewer,
      initial: session.snapshotFor(viewer),
    });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchLifecycle seat={viewer} remoteSeat={remote} />
        </MatchProvider>,
      ),
    );
    const cards = () => [
      ...container.querySelectorAll<HTMLButtonElement>(
        '[data-testid="mulligan"] button[data-card-id]',
      ),
    ];
    expect(cards().length).toBeGreaterThan(0);
    act(() => cards()[0]!.click());
    expect(cards()[0]!.getAttribute("aria-pressed")).toBe("true");

    // The opponent locks in first: the server only moves the public pending flag.
    const applied = session.apply(remote, {
      intentId: "p2-m-1",
      expectedSeq: session.state.seq,
      intent: { type: "mulligan", seat: remote, cardIds: [] },
    });
    expect(applied.ok).toBe(true);
    const next = session.snapshotFor(viewer);
    const entry = next.log.at(-1)!;
    act(() =>
      controller.applyServerMessage({
        type: "state",
        v: PROTOCOL_VERSION,
        matchId: next.matchId,
        seq: next.seq,
        view: next.view,
        legal: next.legal,
        defsAdded: {},
        entry,
        clocks: next.clocks,
        presence: next.presence,
        rematch: next.rematch,
      }),
    );
    // p1 keeps its own prompt and the in-progress selection; nothing was reset.
    expect(container.querySelector('[data-testid="mulligan"]')).not.toBeNull();
    expect(container.textContent).toContain("Your mulligan");
    expect(container.querySelector('[data-testid="remote-mulligan"]')).toBeNull();
    expect(cards()[0]!.getAttribute("aria-pressed")).toBe("true");

    // The seat that locked in sees the waiting panel instead of the prompt.
    const p2Controller = createRemoteMatchController({
      connection: new FakeConnection(),
      roomCode: ROOM.code,
      seat: remote,
      initial: session.snapshotFor(remote),
    });
    act(() =>
      root.render(
        <MatchProvider controller={p2Controller}>
          <MatchLifecycle seat={remote} remoteSeat={viewer} />
        </MatchProvider>,
      ),
    );
    expect(container.querySelector('[data-testid="mulligan"]')).toBeNull();
    expect(container.querySelector('[data-testid="remote-mulligan"]')?.textContent).toContain(
      "Your mulligan is locked in. Waiting for Opponent to choose their mulligan…",
    );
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
    // #1172: online result opts into the short-landscape two-column layout.
    expect(result?.getAttribute("data-online")).toBe("true");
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

  it("shows the opponent left notice and keeps Rematch unavailable while the opponent is gone", () => {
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
    expect(result?.querySelector('[data-testid="online-rematch"]')).toBeNull();
    expect(result?.querySelector('[data-testid="online-rematch-hint"]')).toBeNull();
    expect(result?.textContent).not.toContain("Waiting for Opponent…");
    const history = container.querySelector<HTMLAnchorElement>(
      '[data-testid="game-result"] [data-testid="online-view-history"]',
    );
    expect(history?.textContent).toBe("View in history");
    expect(history?.getAttribute("href")).toBe("/you/matches/match-x");
    const replay = container.querySelector<HTMLAnchorElement>(
      '[data-testid="game-result"] [data-testid="online-watch-replay"]',
    );
    expect(replay?.textContent).toBe("Watch replay");
    expect(replay?.getAttribute("href")).toBe("/you/matches/match-x/replay");
  });

  it("never shows Waiting for Opponent when the opponent is gone and a vote was pending", () => {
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
      rematch: { status: "waiting", votes: ["p1"] },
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
    expect(result?.querySelector('[data-testid="online-rematch"]')).toBeNull();
    expect(result?.querySelector('[data-testid="online-rematch-hint"]')).toBeNull();
    expect(result?.textContent).not.toContain("Waiting for Opponent…");
  });

  it("omits the View in history link for practice rooms without a match history entry", () => {
    const session = scenarioSession("opening");
    session.apply("p2", {
      intentId: "concede-1",
      expectedSeq: session.state.seq,
      intent: { type: "concede", seat: "p2" },
    });
    const controller = createRemoteMatchController({
      connection: new FakeConnection(),
      roomCode: ROOM.code,
      seat: "p1",
      initial: session.snapshotFor("p1"),
    });
    act(() =>
      root.render(
        <OnlineTable
          controller={controller}
          seat="p1"
          room={{ ...ROOM, status: "finished", practice: true }}
          connection="connected"
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    expect(container.querySelector('[data-testid="online-view-history"]')).toBeNull();
    expect(container.querySelector('[data-testid="online-watch-replay"]')).toBeNull();
  });

  it("omits the View in history link when the server marks match history unavailable", () => {
    const session = scenarioSession("opening");
    session.apply("p2", {
      intentId: "concede-1",
      expectedSeq: session.state.seq,
      intent: { type: "concede", seat: "p2" },
    });
    const controller = createRemoteMatchController({
      connection: new FakeConnection(),
      roomCode: ROOM.code,
      seat: "p1",
      initial: session.snapshotFor("p1"),
    });
    act(() =>
      root.render(
        <OnlineTable
          controller={controller}
          seat="p1"
          room={{ ...ROOM, status: "finished", historyAvailable: false }}
          connection="connected"
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    expect(container.querySelector('[data-testid="online-view-history"]')).toBeNull();
    expect(container.querySelector('[data-testid="online-watch-replay"]')).toBeNull();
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
