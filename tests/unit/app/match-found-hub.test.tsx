// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION } from "@/lib/sim/online";
import {
  clearOnlineSession,
  readMatchOrigin,
  takeRequeueRequest,
  writeMatchOrigin,
  writeOnlineSession,
  writeRequeueRequest,
} from "@/app/online/online-session";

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

interface FakeQueueClient {
  readonly send: ReturnType<typeof vi.fn>;
  readonly cancel: ReturnType<typeof vi.fn>;
  readonly dispose: ReturnType<typeof vi.fn>;
}
let lastOptions: {
  onStatus?: (status: "connecting" | "connected" | "closed") => void;
  onQueue?: (message: unknown) => void;
} = {};
let clients: FakeQueueClient[] = [];

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  pushMock.mockReset();
  clients = [];
  lastOptions = {};
  connectQuickMatchMock.mockReset();
  connectQuickMatchMock.mockImplementation((options: typeof lastOptions) => {
    lastOptions = options;
    const client: FakeQueueClient = {
      send: vi.fn().mockReturnValue(true),
      cancel: vi.fn().mockReturnValue(true),
      dispose: vi.fn(),
    };
    clients.push(client);
    return client;
  });
  connectOnlineMock.mockReset();
});

afterEach(() => {
  document.body.innerHTML = "";
});

function renderHub(props: Partial<Parameters<typeof OnlineHub>[0]> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() =>
    root.render(
      <OnlineHub decks={DECKS} account={{ kind: "signed-in", name: "Player One" }} {...props} />,
    ),
  );
  return {
    container,
    byTestId: <T extends HTMLElement = HTMLElement>(id: string) =>
      container.querySelector<T>(`[data-testid="${id}"]`),
    click: (id: string) =>
      act(() => container.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.click()),
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("online session match flow helpers (#1164)", () => {
  it("stores and clears the queue origin and match-found-seen flag per room", () => {
    writeOnlineSession("ROOM2345", "tok-1", "p1");
    writeMatchOrigin("ROOM2345", { kind: "queue", mode: "ranked", deckKey: "starter:annie" });
    expect(readMatchOrigin("ROOM2345")).toEqual({
      kind: "queue",
      mode: "ranked",
      deckKey: "starter:annie",
    });
    expect(readMatchOrigin("OTHER234")).toBeNull();

    clearOnlineSession("ROOM2345");
    expect(readMatchOrigin("ROOM2345")).toBeNull();
  });

  it("consumes a requeue request once and ignores malformed payloads", () => {
    writeRequeueRequest({ mode: "casual", deckKey: "starter:garen" });
    expect(takeRequeueRequest()).toEqual({ mode: "casual", deckKey: "starter:garen" });
    expect(takeRequeueRequest()).toBeNull();
    window.sessionStorage.setItem("riftbound.online.requeue", "{broken");
    expect(takeRequeueRequest()).toBeNull();
    expect(window.sessionStorage.getItem("riftbound.online.requeue")).toBeNull();
    window.sessionStorage.setItem(
      "riftbound.online.requeue",
      JSON.stringify({ mode: "weird", deckKey: "starter:annie" }),
    );
    expect(takeRequeueRequest()).toBeNull();
  });
});

describe("OnlineHub match found flow (#1164)", () => {
  it("records the queue origin when matched and navigates to the room", () => {
    const hub = renderHub();
    hub.click("quick-match");
    act(() => lastOptions.onStatus?.("connected"));
    act(() =>
      lastOptions.onQueue?.({
        type: "queue",
        v: PROTOCOL_VERSION,
        state: "matched",
        mode: "casual",
        roomCode: "ROOM2345",
        seat: "p1",
        token: "tok-1",
      }),
    );
    expect(pushMock).toHaveBeenCalledWith("/online/room/ROOM2345");
    expect(readMatchOrigin("ROOM2345")).toEqual({
      kind: "queue",
      mode: "casual",
      deckKey: "starter:annie",
    });
    hub.unmount();
  });

  it("shows the opponent-left notice when returning from the modal without a requeue", () => {
    const hub = renderHub({ noticeParam: "opponent-left" });
    expect(hub.byTestId("online-hub-notice")?.textContent).toBe(
      "Your opponent left before the match started.",
    );
    hub.unmount();
  });

  it("returns to the queue with a clear notice when the previous match was abandoned", () => {
    vi.useFakeTimers();
    try {
      writeRequeueRequest({ mode: "ranked", deckKey: "starter:garen" });
      const hub = renderHub({ noticeParam: "opponent-left", modeParam: "ranked" });
      act(() => vi.runOnlyPendingTimers());
      act(() => lastOptions.onStatus?.("connected"));
      expect(clients).toHaveLength(1);
      expect(hub.byTestId("queue-panel")).not.toBeNull();
      expect(hub.byTestId("queue-status")?.textContent).toBe("Searching for a Ranked opponent…");
      expect(hub.byTestId("online-hub-notice")?.textContent).toBe(
        "Your opponent left before the match started. Searching again…",
      );
      expect(clients[0]!.send).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "queue",
          action: "join",
          mode: "ranked",
          deck: { kind: "starter", id: "garen" },
        }),
      );
      expect(window.sessionStorage.getItem("riftbound.online.requeue")).toBeNull();
      hub.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});
