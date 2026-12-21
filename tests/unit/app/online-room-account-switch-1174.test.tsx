// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientMessage, RoomView } from "@/lib/sim/online";
import {
  onlineSessionKey,
  readOnlineSession,
  writeOnlineSession,
} from "@/app/online/online-session";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface CapturedOptions {
  readonly hello: () => Extract<ClientMessage, { type: "hello" }>;
  readonly handlers: { readonly onMessage: (message: unknown) => void };
}

const connectOnlineMock = vi.fn();
const replaceMock = vi.fn();
const pushMock = vi.fn();

vi.mock("@/lib/sim/online/connection", () => ({
  connectOnline: (options: CapturedOptions) => connectOnlineMock(options),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock, refresh: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children?: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/components/offline/OfflineProvider", () => ({ useIsOnline: () => true }));

const { OnlineRoom } = await import("@/app/online/room/online-room");

const CODE = "ROOM2345";

const LOBBY: RoomView = {
  code: CODE,
  hostSeat: "p1",
  status: "lobby",
  seed: 7,
  seats: {
    p1: {
      seat: "p1",
      name: "Ana",
      connected: true,
      ready: false,
      deck: { name: "Annie – Dark Child", legend: "Annie - Dark Child", champion: "Annie - Fiery" },
    },
    p2: {
      seat: "p2",
      name: "Bea",
      connected: true,
      ready: false,
      deck: {
        name: "Garen – Might of Demacia",
        legend: "Garen - Might of Demacia",
        champion: "Garen - Might of Demacia",
      },
    },
  },
  matchId: null,
  rematch: { status: "idle", votes: [] },
  spectatorCount: 0,
  canSpectate: false,
  practice: false,
  mode: "casual",
};

let container: HTMLDivElement;
let root: Root;
let captured: CapturedOptions | null;
let sendMock: ReturnType<typeof vi.fn>;
let disposeMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  connectOnlineMock.mockReset();
  captured = null;
  sendMock = vi.fn().mockReturnValue(true);
  disposeMock = vi.fn();
  connectOnlineMock.mockImplementation((options: CapturedOptions) => {
    captured = options;
    return { status: "connected", send: sendMock, close: disposeMock, dispose: disposeMock };
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

function renderRoom(authToken = "auth-b", accountName?: string) {
  act(() =>
    root.render(
      <OnlineRoom
        code={CODE}
        authToken={authToken}
        {...(accountName === undefined ? {} : { accountName })}
      />,
    ),
  );
  if (captured === null) throw new Error("connection was not created");
  return captured;
}

function emitError(code: string, message: string) {
  act(() =>
    captured!.handlers.onMessage({
      type: "error",
      v: 1,
      code,
      message,
    }),
  );
}

describe("OnlineRoom stale seat token recovery (#1174)", () => {
  it("clears a seat token from another account and retries join as a new seat", () => {
    writeOnlineSession(CODE, "token-of-account-a", "p1");
    const options = renderRoom("auth-b");
    expect(options.hello()).toMatchObject({
      type: "hello",
      action: "resume",
      roomCode: CODE,
      token: "token-of-account-a",
      authToken: "auth-b",
    });

    emitError("unauthorized", "Seat belongs to another account");

    expect(window.localStorage.getItem(onlineSessionKey(CODE))).toBeNull();
    expect(readOnlineSession(CODE)).toBeNull();
    const join = sendMock.mock.calls
      .map(([message]) => message)
      .find((message) => message.type === "hello");
    expect(join).toMatchObject({
      type: "hello",
      action: "join",
      roomCode: CODE,
      authToken: "auth-b",
    });
    expect(join).not.toHaveProperty("token");

    // A second unauthorized for the fallback join must not trigger a loop.
    sendMock.mockClear();
    emitError("unauthorized", "Join or resume a room first");
    expect(sendMock).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Join or resume a room first",
    );
  });

  it("does not clear a valid seat token on account-auth or in-room unauthorized errors", () => {
    writeOnlineSession(CODE, "valid-seat-token", "p1");
    renderRoom("auth-b");

    emitError("unauthorized", "Invalid account token");
    expect(readOnlineSession(CODE)).toEqual({ token: "valid-seat-token", seat: "p1" });
    expect(sendMock).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Invalid account token");

    act(() =>
      captured!.handlers.onMessage({
        type: "welcome",
        v: 1,
        role: "player",
        seat: "p1",
        roomCode: CODE,
        token: "valid-seat-token",
        room: LOBBY,
      }),
    );
    emitError("unauthorized", "Join or resume a room first");
    expect(readOnlineSession(CODE)).toEqual({ token: "valid-seat-token", seat: "p1" });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("uses the signed-in account name when joining a room link directly", () => {
    const options = renderRoom("auth-b", "Marco");
    expect(options.hello()).toMatchObject({
      type: "hello",
      action: "join",
      roomCode: CODE,
      name: "Marco",
    });
  });

  it("joins the open seat after dropping an invalid stored token", () => {
    writeOnlineSession(CODE, "expired-token", "p1");
    const options = renderRoom("auth-b");
    expect(options.hello()).toMatchObject({ action: "resume", token: "expired-token" });

    emitError("unauthorized", "Invalid seat token");
    expect(readOnlineSession(CODE)).toBeNull();
    const join = sendMock.mock.calls
      .map(([message]) => message)
      .find((message) => message.type === "hello");
    expect(join).toMatchObject({ type: "hello", action: "join", roomCode: CODE });

    act(() =>
      options.handlers.onMessage({
        type: "welcome",
        v: 1,
        role: "player",
        seat: "p2",
        roomCode: CODE,
        token: "token-of-account-b",
        room: LOBBY,
      }),
    );
    expect(readOnlineSession(CODE)).toEqual({ token: "token-of-account-b", seat: "p2" });
    expect(container.querySelector('[data-testid="online-lobby"]')).not.toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});
