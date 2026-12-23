// @vitest-environment jsdom
/** #1301: "Find match" e "Create a room" do /play continuam no /online com deck e modo escolhidos. */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION } from "@/lib/sim/online";
import { writeRequeueRequest, writeRoomRequest } from "@/app/online/online-session";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const connectQuickMatchMock = vi.fn();
const connectOnlineMock = vi.fn();
const pushMock = vi.fn();

vi.mock("@/lib/sim/client/online/extensions/queue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/sim/client/online/extensions/queue")>();
  return { ...actual, connectQuickMatch: (options: unknown) => connectQuickMatchMock(options) };
});
vi.mock("@/lib/sim/online/connection", () => ({
  connectOnline: (options: unknown) => connectOnlineMock(options),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/components/offline/OfflineProvider", () => ({ useIsOnline: () => true }));

const { OnlineHub } = await import("@/app/online/online-hub");

const DECKS = [
  {
    kind: "starter" as const,
    id: "annie",
    name: "Annie – Dark Child",
    legend: "Annie - Dark Child",
    isLegal: true,
  },
  {
    kind: "starter" as const,
    id: "garen",
    name: "Garen – Might of Demacia",
    legend: "Garen - Might of Demacia",
    isLegal: true,
  },
];

interface QueueOptions {
  onStatus?: (status: "connecting" | "connected" | "closed") => void;
}
interface RoomOptions {
  hello: () => Record<string, unknown>;
  handlers: { onMessage: (message: unknown) => void };
}
let queueOptions: QueueOptions = {};
const queueSend = vi.fn().mockReturnValue(true);
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/online");
  pushMock.mockReset();
  queueSend.mockClear();
  connectQuickMatchMock.mockReset();
  connectQuickMatchMock.mockImplementation((options: QueueOptions) => {
    queueOptions = options;
    return { send: queueSend, cancel: vi.fn(), dispose: vi.fn() };
  });
  connectOnlineMock.mockReset();
  connectOnlineMock.mockImplementation(() => ({ dispose: vi.fn() }));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

function arrive(noticeParam: string) {
  window.history.replaceState(null, "", `/online?notice=${noticeParam}`);
  act(() =>
    root.render(
      <OnlineHub
        decks={DECKS}
        account={{ kind: "signed-in", name: "Player One" }}
        noticeParam={noticeParam}
      />,
    ),
  );
  act(() => vi.runOnlyPendingTimers());
}

const byTestId = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);

describe("arriving from Find match", () => {
  it("starts the search for the chosen queue and deck", () => {
    writeRequeueRequest({ mode: "ranked", deckKey: "starter:garen" });
    arrive("find-match");
    act(() => queueOptions.onStatus?.("connected"));
    expect(queueSend).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "queue",
        action: "join",
        mode: "ranked",
        deck: { kind: "starter", id: "garen" },
      }),
    );
    expect(byTestId("queue-panel")).not.toBeNull();
    expect(byTestId("online-hub-notice")).toBeNull();
    expect(window.location.search).toBe("");
  });

  it("just opens the hub when there is nothing to search for", () => {
    arrive("find-match");
    expect(connectQuickMatchMock).not.toHaveBeenCalled();
    expect(byTestId("quick-match")).not.toBeNull();
  });
});

describe("arriving from Create a room", () => {
  it("creates the room with the chosen deck and undo, then goes to it", () => {
    writeRoomRequest({ deckKey: "starter:garen", undo: true });
    arrive("create-room");
    expect(connectOnlineMock).toHaveBeenCalledOnce();
    const options = connectOnlineMock.mock.calls[0]![0] as RoomOptions;
    expect(options.hello()).toMatchObject({
      type: "hello",
      v: PROTOCOL_VERSION,
      action: "create",
      name: "Player One",
      practice: true,
      deck: { kind: "starter", id: "garen" },
    });
    expect(byTestId("online-create")!.textContent).toBe("Creating room…");
    act(() =>
      options.handlers.onMessage({
        type: "welcome",
        roomCode: "ROOM2345",
        seat: "p1",
        token: "tok",
      }),
    );
    expect(pushMock).toHaveBeenCalledWith("/online/room/ROOM2345");
    expect(window.location.search).toBe("");
  });

  it("creates a room without undo when the choice was off", () => {
    writeRoomRequest({ deckKey: "starter:annie", undo: false });
    arrive("create-room");
    const options = connectOnlineMock.mock.calls[0]![0] as RoomOptions;
    expect(options.hello()).not.toHaveProperty("practice");
  });

  it("does not create a room again without a new request", () => {
    arrive("create-room");
    expect(connectOnlineMock).not.toHaveBeenCalled();
  });
});
