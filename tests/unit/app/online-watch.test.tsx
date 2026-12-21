// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SCENARIOS } from "@/lib/sim/client/scenarios";
import {
  MatchSession,
  PROTOCOL_VERSION,
  type RoomView,
  type ServerMessage,
} from "@/lib/sim/online";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Handlers = {
  onMessage(message: ServerMessage): void;
  onStatus(status: string, info?: unknown): void;
};

const connectOnlineMock = vi.fn();

vi.mock("@/lib/sim/online/connection", () => ({
  connectOnline: (options: { readonly handlers: Handlers }) => connectOnlineMock(options),
}));

const { OnlineWatch } = await import("@/app/online/online-watch");

const V = PROTOCOL_VERSION;

const ROOM: RoomView = {
  code: "WATCH234",
  hostSeat: "p1",
  status: "lobby",
  seed: 7,
  seats: { p1: { seat: "p1", name: "Ana", connected: true, ready: false } },
  matchId: null,
  rematch: { status: "idle", votes: [] },
  spectatorCount: 0,
  canSpectate: true,
  practice: false,
  mode: "casual",
};

function liveSnapshot() {
  const scenario = SCENARIOS.incinerate;
  const session = MatchSession.fromConfig(scenario.config, scenario.defs, undefined, {
    initialIntents: scenario.intents,
  });
  return { matchId: session.matchId, snapshot: session.snapshotForSpectator() };
}

function welcome(room: RoomView, snapshot?: ReturnType<typeof liveSnapshot>["snapshot"]) {
  return {
    type: "welcome" as const,
    v: V,
    role: "spectator" as const,
    roomCode: room.code,
    room,
    ...(snapshot === undefined ? {} : { snapshot }),
  };
}

describe("OnlineWatch connection lifecycle (#1130)", () => {
  let container: HTMLDivElement;
  let root: Root;
  let handlers: Handlers;

  beforeEach(() => {
    connectOnlineMock.mockReset();
    connectOnlineMock.mockImplementation((options: { handlers: Handlers }) => {
      handlers = options.handlers;
      return {
        status: "connected",
        send: vi.fn().mockReturnValue(true),
        close: vi.fn(),
        dispose: vi.fn(),
      };
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function render() {
    act(() => root.render(<OnlineWatch code={ROOM.code} />));
  }

  it("leaves the stale lobby and shows the error when room_not_found arrives", () => {
    render();
    act(() => handlers.onMessage(welcome(ROOM)));
    expect(container.querySelector('[data-testid="online-watch-lobby"]')).not.toBeNull();

    act(() =>
      handlers.onMessage({
        type: "error",
        v: V,
        code: "room_not_found",
        message: `Room ${ROOM.code} was not found`,
      }),
    );
    expect(container.querySelector('[data-testid="online-watch-lobby"]')).toBeNull();
    expect(container.querySelector('[data-testid="online-watch-error"]')?.textContent).toContain(
      `Room ${ROOM.code} was not found`,
    );
  });

  it("leaves the lobby as soon as the server sends room.status=closed", () => {
    render();
    act(() => handlers.onMessage(welcome(ROOM)));
    act(() => handlers.onMessage({ type: "room", v: V, room: { ...ROOM, status: "closed" } }));
    expect(container.querySelector('[data-testid="online-watch-lobby"]')).toBeNull();
    expect(container.querySelector('[data-testid="online-watch-error"]')?.textContent).toContain(
      `Room ${ROOM.code} is closed`,
    );
  });

  it("replaces a loaded live board with the error after an earlier welcome snapshot", () => {
    const live = liveSnapshot();
    render();
    act(() =>
      handlers.onMessage(
        welcome({ ...ROOM, status: "playing", matchId: live.matchId }, live.snapshot),
      ),
    );
    expect(container.querySelector('[data-testid="spectator-table"]')).not.toBeNull();

    act(() =>
      handlers.onMessage({
        type: "error",
        v: V,
        code: "room_not_found",
        message: `Room ${ROOM.code} was not found`,
      }),
    );
    expect(container.querySelector('[data-testid="spectator-table"]')).toBeNull();
    expect(container.querySelector('[data-testid="online-watch-error"]')).not.toBeNull();
  });

  it("clears the error and restores the board when a reconnect welcome carries a snapshot", () => {
    const live = liveSnapshot();
    render();
    act(() => handlers.onMessage(welcome(ROOM)));
    act(() =>
      handlers.onMessage({
        type: "error",
        v: V,
        code: "room_not_found",
        message: `Room ${ROOM.code} was not found`,
      }),
    );
    act(() =>
      handlers.onMessage(
        welcome({ ...ROOM, status: "playing", matchId: live.matchId }, live.snapshot),
      ),
    );
    expect(container.querySelector('[data-testid="online-watch-error"]')).toBeNull();
    expect(container.querySelector('[data-testid="spectator-table"]')).not.toBeNull();
  });
});
