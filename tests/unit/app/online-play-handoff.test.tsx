// @vitest-environment jsdom
/** #1301: "Create a room" do /play continua no /online com o deck e o undo escolhidos. */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION } from "@/lib/sim/online";
import { writeRoomRequest } from "@/app/online/online-session";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const connectOnlineMock = vi.fn();
const pushMock = vi.fn();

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

interface RoomOptions {
  hello: () => Record<string, unknown>;
  handlers: { onMessage: (message: unknown) => void };
}
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/online");
  pushMock.mockReset();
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
