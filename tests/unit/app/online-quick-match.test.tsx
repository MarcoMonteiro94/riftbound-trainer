// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayDeckView } from "@/app/play/play-decks";
import type { OnlineDeckOption } from "@/app/online/online-decks";
import { PROTOCOL_VERSION } from "@/lib/sim/online";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("server-only", () => ({}));

const loadDeckCatalogMock = vi.fn();
const connectQuickMatchMock = vi.fn();
const connectOnlineMock = vi.fn();
const pushMock = vi.fn();

vi.mock("@/lib/auth/server", () => ({
  getOwnerId: async () => null,
  getSessionAccessToken: async () => "test-token",
}));
vi.mock("@/lib/auth/guard", () => ({
  requirePageUser: async () => ({
    id: "test",
    email: null,
    displayName: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  }),
}));
const getViewerMock = vi.fn(async (): Promise<unknown> => null);
vi.mock("@/lib/auth/profile", () => ({ getViewer: () => getViewerMock() }));
vi.mock("@/app/play/deck-catalog", () => ({
  loadDeckCatalog: () => loadDeckCatalogMock(),
}));
vi.mock("@/lib/sim/client/online/extensions/queue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/sim/client/online/extensions/queue")>();
  return {
    ...actual,
    connectQuickMatch: (options: unknown) => connectQuickMatchMock(options),
  };
});
vi.mock("@/lib/sim/online/connection", () => ({
  connectOnline: (options: unknown) => connectOnlineMock(options),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), refresh: vi.fn() }),
}));

const { onlineDeckOptions } = await import("@/app/online/online-decks");
const { OnlineHub } = await import("@/app/online/online-hub");
const { formatElapsed, queueEstimate } = await import("@/app/online/queue-panel");
const { default: OnlinePage } = await import("@/app/online/page");
const { default: OnlineRoomPage } = await import("@/app/online/room/[code]/page");

const view = (
  overrides: Partial<PlayDeckView> & Pick<PlayDeckView, "id" | "name" | "kind">,
): PlayDeckView => ({
  legendName: "Annie - Dark Child",
  domains: [],
  artUrls: [],
  mainCount: 40,
  runeCount: 12,
  battlefieldCount: 3,
  unscriptedCount: 0,
  isLegal: true,
  issues: [],
  unsupportedCount: 0,
  ...overrides,
});

const DECKS = [
  view({
    id: "annie",
    name: "Annie – Dark Child",
    kind: "starter",
    artUrls: ["https://images.rifthunt.com/cards/annie.png", null],
  }),
  view({
    id: "garen",
    name: "Garen – Might of Demacia",
    kind: "starter",
    legendName: "Garen - Might of Demacia",
  }),
  view({
    id: "saved-legal",
    name: "Saved Garen",
    kind: "saved",
    legendName: "Garen - Might of Demacia",
    editHref: "/decks/saved-legal",
  }),
  view({
    id: "saved-draft",
    name: "Half built",
    kind: "saved",
    isLegal: false,
    issues: ["The Main Deck has 38 cards with the Chosen Champion; the minimum is 40."],
    editHref: "/decks/saved-draft",
  }),
  view({ id: "local-1", name: "Local draft", kind: "local" }),
];

const OPTIONS = [
  {
    kind: "starter" as const,
    id: "annie",
    name: "Annie – Dark Child",
    legend: "Annie - Dark Child",
    isLegal: true,
    artUrls: ["https://images.rifthunt.com/cards/annie.png", null],
    issues: [],
  },
  {
    kind: "starter" as const,
    id: "garen",
    name: "Garen – Might of Demacia",
    legend: "Garen - Might of Demacia",
    isLegal: true,
    artUrls: [],
    issues: [],
  },
  {
    kind: "saved" as const,
    id: "saved-legal",
    name: "Saved Garen",
    legend: "Garen - Might of Demacia",
    isLegal: true,
    artUrls: [],
    issues: [],
    editHref: "/decks/saved-legal",
  },
];

const INVALID_OPTION = {
  kind: "saved" as const,
  id: "saved-draft",
  name: "Half built",
  legend: "Annie - Dark Child",
  isLegal: false,
  artUrls: [],
  issues: ["The Main Deck has 38 cards with the Chosen Champion; the minimum is 40."],
  editHref: "/decks/saved-draft",
};

interface FakeQueueClient {
  status: "connecting" | "connected" | "closed";
  readonly send: ReturnType<typeof vi.fn>;
  readonly cancel: ReturnType<typeof vi.fn>;
  readonly dispose: ReturnType<typeof vi.fn>;
}

interface QueueHandlers {
  onStatus?: (status: "connecting" | "connected" | "closed") => void;
  onQueue?: (message: unknown) => void;
  onError?: (message: { message: string }) => void;
}

let clients: FakeQueueClient[] = [];
let lastOptions: QueueHandlers = {};

beforeEach(() => {
  clients = [];
  lastOptions = {};
  pushMock.mockReset();
  window.localStorage.clear();
  window.sessionStorage.clear();
  connectQuickMatchMock.mockReset();
  connectQuickMatchMock.mockImplementation((options: QueueHandlers) => {
    lastOptions = options;
    const client: FakeQueueClient = {
      status: "connecting",
      send: vi.fn().mockReturnValue(true),
      cancel: vi.fn().mockReturnValue(true),
      dispose: vi.fn(),
    };
    clients.push(client);
    return client;
  });
  connectOnlineMock.mockReset();
  connectOnlineMock.mockImplementation(() => ({
    dispose: vi.fn(),
    send: vi.fn().mockReturnValue(true),
  }));
});

function setValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function renderHub(
  decks: readonly OnlineDeckOption[] = OPTIONS,
  extra: {
    account?: { kind: "signed-in"; name: string };
    authToken?: string;
    modeParam?: string;
    betaAccess?: boolean;
  } = {},
) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() =>
    root.render(
      <OnlineHub decks={decks} account={{ kind: "signed-in", name: "Player One" }} {...extra} />,
    ),
  );
  return {
    container,
    root,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
    byTestId: <T extends HTMLElement = HTMLElement>(id: string) =>
      container.querySelector<T>(`[data-testid="${id}"]`),
    click: (id: string) =>
      act(() => {
        container.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.click();
      }),
  };
}

describe("onlineDeckOptions", () => {
  it("maps art, issues and editor links, keeping invalid saved decks unless legalOnly", () => {
    expect(onlineDeckOptions(DECKS)).toEqual([...OPTIONS, INVALID_OPTION]);
    expect(onlineDeckOptions(DECKS, { legalOnly: true })).toEqual(OPTIONS);
  });

  it("the /online page passes starters, saved decks and the real account name to the hub", async () => {
    loadDeckCatalogMock.mockResolvedValue({ decks: DECKS, unavailable: false });
    getViewerMock.mockResolvedValueOnce({
      user: { id: "u1", email: "marco@riftbound.gg", displayName: "Marco" },
      profile: { displayName: null },
      premium: false,
    });
    const element = (await OnlinePage({
      searchParams: Promise.resolve({ seed: "7", mode: "ranked" }),
    })) as {
      props: {
        decks?: unknown;
        seedParam?: string;
        modeParam?: string;
        authToken?: string;
        account?: { kind: string; name?: string };
        accountId?: string;
        betaAccess?: boolean;
      };
    };
    expect(element.props.decks).toEqual([...OPTIONS, INVALID_OPTION]);
    expect(element.props.seedParam).toBe("7");
    expect(element.props.modeParam).toBe("ranked");
    expect(element.props.authToken).toBe("test-token");
    expect(element.props.account).toEqual({ kind: "signed-in", name: "Marco" });
    expect(element.props.accountId).toBe("test");
    expect(element.props.betaAccess).toBe(true);
  });

  it("the /online page marks non-beta accounts so the hub hides Ranked (#1209)", async () => {
    loadDeckCatalogMock.mockResolvedValue({ decks: DECKS, unavailable: false });
    const element = (await OnlinePage({
      searchParams: Promise.resolve({ mode: "ranked" }),
    })) as { props: { betaAccess?: boolean } };
    expect(element.props.betaAccess).toBe(true);
  });
});

describe("online account name propagation", () => {
  it("the /online/room page passes the real account name to the room", async () => {
    loadDeckCatalogMock.mockResolvedValue({ decks: DECKS, unavailable: false });
    getViewerMock.mockResolvedValueOnce({
      user: { id: "u1", email: "marco@riftbound.gg", displayName: "Marco" },
      profile: { displayName: null },
      premium: false,
    });
    const element = (await OnlineRoomPage({
      params: Promise.resolve({ code: "room2345" }),
    })) as {
      props: { code?: string; accountName?: string; accountId?: string; betaAccess?: boolean };
    };
    expect(element.props.code).toBe("ROOM2345");
    expect(element.props.accountName).toBe("Marco");
    expect(element.props.accountId).toBe("test");
    expect(element.props.betaAccess).toBe(true);
  });
});

describe("queue helpers", () => {
  it("formats elapsed time and static estimates honestly", () => {
    expect(formatElapsed(0)).toBe("0:00");
    expect(formatElapsed(14)).toBe("0:14");
    expect(formatElapsed(65)).toBe("1:05");
    expect(queueEstimate("casual")).toBe("Usually under a minute.");
    expect(queueEstimate("ranked")).toBe("Near your rating · Usually under 2 min.");
    expect(queueEstimate("ranked", 1240)).toBe("Near Rating 1240 · Usually under 2 min.");
  });
});

describe("OnlineHub Match Finder (Option A)", () => {
  let mounted: ReturnType<typeof renderHub> | null = null;

  afterEach(() => {
    mounted?.unmount();
    mounted = null;
  });

  it("shows the signed-in home with deck, Casual default, primary CTA and friend/watch cards", () => {
    mounted = renderHub();
    expect(mounted.container.querySelector("h1")?.textContent).toBe("Play online");
    expect(mounted.byTestId("selected-deck-name")?.textContent).toBe("Annie – Dark Child");
    expect(mounted.byTestId("mode-casual")?.getAttribute("aria-checked")).toBe("true");
    expect(mounted.byTestId("mode-ranked")?.getAttribute("aria-checked")).toBe("false");
    expect(mounted.byTestId("quick-match")?.textContent).toContain("Find Casual match");
    expect(mounted.byTestId("account-chip")?.getAttribute("data-account")).toBe("signed-in");
    expect(mounted.byTestId("account-chip")?.textContent).toContain("Player");
    expect(mounted.byTestId("account-signin")).toBeNull();
    expect(mounted.container.textContent).toContain("Private room");
    expect(mounted.container.textContent).toContain("Watch a match");
    expect(mounted.byTestId("join-code-inline")).not.toBeNull();
    expect(mounted.byTestId("watch-room-code-input")).not.toBeNull();
  });

  it("opens the inline deck picker, blocks an invalid deck and applies a legal one", () => {
    mounted = renderHub([...OPTIONS, INVALID_OPTION]);
    mounted.click("deck-change");
    expect(mounted.byTestId("deck-picker")).not.toBeNull();
    expect(mounted.byTestId("deck-option-starter-annie")?.getAttribute("aria-checked")).toBe(
      "true",
    );

    mounted.click("deck-option-saved-saved-draft");
    expect(mounted.byTestId("deck-issues")?.textContent).toContain("The Main Deck has 38 cards");
    expect(mounted.byTestId("fix-deck")?.getAttribute("href")).toBe("/decks/saved-draft");
    expect(mounted.byTestId<HTMLButtonElement>("deck-use")?.disabled).toBe(true);

    mounted.click("deck-option-starter-garen");
    expect(mounted.byTestId<HTMLButtonElement>("deck-use")?.disabled).toBe(false);
    mounted.click("deck-use");
    expect(mounted.byTestId("deck-picker")).toBeNull();
    expect(mounted.byTestId("selected-deck-name")?.textContent).toBe("Garen – Might of Demacia");
  });

  it("cancelling the picker keeps the current deck", () => {
    mounted = renderHub();
    mounted.click("deck-change");
    mounted.click("deck-option-starter-garen");
    mounted.click("deck-cancel");
    expect(mounted.byTestId("deck-picker")).toBeNull();
    expect(mounted.byTestId("selected-deck-name")?.textContent).toBe("Annie – Dark Child");
  });

  it("lets a signed-in account choose Ranked without an inline sign-in gate", () => {
    mounted = renderHub();
    mounted.click("mode-ranked");
    expect(mounted.byTestId("mode-ranked")?.getAttribute("aria-checked")).toBe("true");
    expect(mounted.byTestId("ranked-locked")).toBeNull();
    expect(mounted.byTestId("signin-ranked")).toBeNull();
    expect(mounted.byTestId("quick-match")?.textContent).toContain("Find Ranked match");
  });

  it("shows a discreet leaderboard link only while Ranked is selected", () => {
    mounted = renderHub();
    expect(mounted.byTestId("leaderboard-link")).toBeNull();
    mounted.click("mode-ranked");
    const link = mounted.byTestId<HTMLAnchorElement>("leaderboard-link");
    expect(link?.getAttribute("href")).toBe("/leaderboard");
    expect(link?.textContent).toContain("View leaderboard");
    mounted.click("mode-casual");
    expect(mounted.byTestId("leaderboard-link")).toBeNull();
  });
  it("never shows an invented rating for a signed-in account and lets Ranked use the server", () => {
    mounted = renderHub(OPTIONS, { account: { kind: "signed-in", name: "Marco" } });
    expect(mounted.byTestId("account-chip")?.textContent).toContain("Marco");
    expect(mounted.byTestId("account-chip")?.textContent).not.toContain("1240");
    expect(mounted.container.textContent).not.toContain("1240");
    mounted.click("mode-ranked");
    expect(mounted.byTestId("ranked-unavailable")).toBeNull();
    expect(mounted.byTestId("quick-match")?.textContent).toContain("Find Ranked match");
  });

  it("starts Casual search with status live region, timer, hide/show and cancel", () => {
    vi.useFakeTimers();
    try {
      mounted = renderHub();
      mounted.click("quick-match");
      expect(mounted.byTestId("queue-panel")).not.toBeNull();
      const status = mounted.byTestId("queue-status")!;
      expect(status.textContent).toBe("Searching for a Casual opponent…");
      expect(status.getAttribute("role")).toBe("status");
      expect(status.getAttribute("aria-live")).toBe("polite");
      expect(status.getAttribute("aria-atomic")).toBe("true");
      const timer = mounted.byTestId("queue-timer")!;
      expect(timer.getAttribute("role")).toBe("timer");
      expect(timer.getAttribute("aria-label")).toBe("Elapsed 0:00");
      expect(status.contains(timer)).toBe(false);
      expect(mounted.container.textContent).toContain("Usually under a minute.");
      expect(mounted.container.textContent).toContain("Cancel search to change your deck or mode.");

      act(() => lastOptions.onStatus?.("connected"));
      expect(clients[0]!.send).toHaveBeenCalledWith({
        type: "queue",
        v: PROTOCOL_VERSION,
        action: "join",
        name: "Player One",
        deck: { kind: "starter", id: "annie" },
      });

      act(() => {
        vi.advanceTimersByTime(1400);
      });
      expect(mounted.byTestId("queue-timer")?.getAttribute("aria-label")).toBe("Elapsed 0:01");
      expect(mounted.byTestId("queue-timer")?.textContent).toContain("0:01");

      mounted.click("queue-hide");
      expect(mounted.byTestId("queue-bar")).not.toBeNull();
      expect(mounted.byTestId("find-panel")).toBeNull();
      expect(mounted.byTestId("queue-status")?.textContent).toBe(
        "Searching for a Casual opponent…",
      );
      expect(mounted.container.textContent).toContain("Casual · No rating");
      expect(mounted.container.textContent).toContain("Private room");

      mounted.click("queue-show");
      expect(mounted.byTestId("queue-panel")).not.toBeNull();
      expect(mounted.byTestId("queue-bar")).toBeNull();

      mounted.click("queue-cancel");
      expect(clients[0]!.cancel).toHaveBeenCalledTimes(1);
      act(() => lastOptions.onQueue?.({ type: "queue", v: PROTOCOL_VERSION, state: "cancelled" }));
      expect(mounted.byTestId("queue-panel")).toBeNull();
      expect(mounted.byTestId("quick-match")?.textContent).toContain("Find Casual match");
      expect(mounted.byTestId("online-hub-notice")?.textContent).toBe("Search cancelled.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the server's rejection with Retry while keeping deck and mode", () => {
    mounted = renderHub();
    mounted.click("quick-match");
    act(() => lastOptions.onStatus?.("connected"));
    act(() => lastOptions.onError?.({ message: "The Main Deck has 1 card; the minimum is 40." }));
    expect(mounted.byTestId("queue-error")?.textContent).toContain(
      "The Main Deck has 1 card; the minimum is 40.",
    );
    expect(mounted.container.textContent).toContain("Your deck and mode are kept.");
    expect(mounted.byTestId("selected-deck-name")?.textContent).toBe("Annie – Dark Child");

    mounted.click("retry-match");
    expect(connectQuickMatchMock).toHaveBeenCalledTimes(2);
    expect(clients).toHaveLength(2);
    act(() => lastOptions.onStatus?.("connected"));
    expect(clients[1]!.send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "queue",
        action: "join",
        deck: { kind: "starter", id: "annie" },
      }),
    );
  });

  it("shows a clear error and retry when the server is unreachable", () => {
    mounted = renderHub();
    mounted.click("quick-match");
    act(() => lastOptions.onStatus?.("closed"));
    expect(mounted.byTestId("queue-error")?.textContent).toContain(
      "Could not reach the game server",
    );
    expect(mounted.byTestId("queue-error")?.textContent).toContain(
      "Check your connection and try again.",
    );
    expect(mounted.byTestId<HTMLButtonElement>("retry-match")).not.toBeNull();
  });

  it("pauses the queue on reconnect, then retries with Try again", () => {
    mounted = renderHub();
    mounted.click("quick-match");
    act(() => lastOptions.onStatus?.("connected"));
    act(() => lastOptions.onStatus?.("closed"));
    expect(mounted.byTestId("reconnect-banner")?.textContent).toContain(
      "Connection lost. Reconnecting… Your search is paused.",
    );
    expect(mounted.byTestId("queue-status")?.getAttribute("role")).toBeNull();
    expect(mounted.byTestId("queue-timer")?.getAttribute("aria-label")).toBe(
      "Elapsed 0:00, paused",
    );
    expect(mounted.container.textContent).toContain("Paused while we reconnect.");
    mounted.click("queue-retry");
    expect(connectQuickMatchMock).toHaveBeenCalledTimes(2);
    expect(mounted.byTestId("reconnect-banner")).toBeNull();
    expect(mounted.byTestId("queue-status")?.getAttribute("role")).toBe("status");
  });

  it("navigates to the room with a stored session when matched", () => {
    mounted = renderHub();
    mounted.click("quick-match");
    act(() => lastOptions.onStatus?.("connected"));
    act(() =>
      lastOptions.onQueue?.({
        type: "queue",
        v: PROTOCOL_VERSION,
        state: "matched",
        roomCode: "ROOM2345",
        seat: "p2",
        token: "tok-1",
      }),
    );
    expect(pushMock).toHaveBeenCalledWith("/online/room/ROOM2345");
    const stored = window.localStorage.getItem("riftbound.online.session.ROOM2345");
    expect(JSON.parse(stored!)).toEqual({ token: "tok-1", seat: "p2" });
  });

  it("sends ranked mode and auth token when a test auth token is present", () => {
    (
      window as unknown as { __RIFTBOUND_ONLINE_AUTH_TOKEN__?: string }
    ).__RIFTBOUND_ONLINE_AUTH_TOKEN__ = "tok-ranked";
    try {
      mounted = renderHub(OPTIONS, {
        modeParam: "ranked",
        account: { kind: "signed-in", name: "Marco" },
      });
      expect(mounted.byTestId("mode-ranked")?.getAttribute("aria-checked")).toBe("true");
      expect(mounted.byTestId("account-chip")?.getAttribute("data-account")).toBe("signed-in");
      mounted.click("quick-match");
      act(() => lastOptions.onStatus?.("connected"));
      expect(clients[0]!.send).toHaveBeenCalledWith({
        type: "queue",
        v: PROTOCOL_VERSION,
        action: "join",
        mode: "ranked",
        name: "Marco",
        deck: { kind: "starter", id: "annie" },
        authToken: "tok-ranked",
      });
      act(() =>
        lastOptions.onQueue?.({
          type: "queue",
          v: PROTOCOL_VERSION,
          state: "waiting",
          mode: "ranked",
          position: 1,
          rating: {
            season: "2026-12",
            rating: 1200,
            peakRating: 1200,
            games: 0,
            wins: 0,
            losses: 0,
          },
        }),
      );
      expect(mounted.container.textContent).toContain("Near Rating 1200");
      expect(mounted.byTestId("queue-timer")).not.toBeNull();
    } finally {
      delete (window as unknown as { __RIFTBOUND_ONLINE_AUTH_TOKEN__?: string })
        .__RIFTBOUND_ONLINE_AUTH_TOKEN__;
    }
  });

  it("sends the server auth token when creating a room", () => {
    mounted = renderHub(OPTIONS, { authToken: "server-token" });
    mounted.click("open-private");
    act(() => {
      mounted!.byTestId("online-create")!.click();
    });
    const options = connectOnlineMock.mock.calls[0]![0] as { hello: () => unknown };
    expect(options.hello()).toMatchObject({
      type: "hello",
      action: "create",
      authToken: "server-token",
    });
  });

  it("prefills private room names from the account and sends them without editing", () => {
    mounted = renderHub(OPTIONS, { account: { kind: "signed-in", name: "Marco" } });
    mounted.click("open-private");
    expect(mounted.byTestId<HTMLInputElement>("online-create-name")?.value).toBe("Marco");
    expect(mounted.byTestId<HTMLInputElement>("online-join-name")?.value).toBe("Marco");
    act(() => {
      mounted!.byTestId("online-create")!.click();
    });
    const options = connectOnlineMock.mock.calls[0]![0] as { hello: () => unknown };
    expect(options.hello()).toEqual({
      type: "hello",
      v: PROTOCOL_VERSION,
      action: "create",
      name: "Marco",
    });
  });

  it("opens the private view, creates a room and validates inline join and watch codes", () => {
    mounted = renderHub();
    mounted.click("open-private");
    expect(mounted.container.querySelector("h1")?.textContent).toBe("Private room");
    const createName = mounted.byTestId<HTMLInputElement>("online-create-name")!;
    act(() => setValue(createName, "Ana"));
    act(() => {
      mounted!.byTestId("online-create")!.click();
    });
    expect(connectOnlineMock).toHaveBeenCalledTimes(1);
    const options = connectOnlineMock.mock.calls[0]![0] as {
      hello: () => unknown;
      handlers: { onMessage: (message: unknown) => void };
    };
    expect(options.hello()).toEqual({
      type: "hello",
      v: PROTOCOL_VERSION,
      action: "create",
      name: "Ana",
    });
    act(() =>
      options.handlers.onMessage({
        type: "welcome",
        v: PROTOCOL_VERSION,
        roomCode: "ROOM2345",
        seat: "p1",
        token: "tok-1",
        room: {},
      }),
    );
    expect(pushMock).toHaveBeenCalledWith("/online/room/ROOM2345");

    mounted.click("online-join");
    expect(mounted.byTestId("join-error")?.textContent).toBe(
      "Enter a room code (4–16 uppercase letters and digits).",
    );
    expect(mounted.byTestId("online-join-code")?.getAttribute("aria-invalid")).toBe("true");
    const joinCode = mounted.byTestId<HTMLInputElement>("online-join-code")!;
    act(() => setValue(joinCode, "room2345"));
    act(() => {
      mounted!.byTestId("online-join")!.click();
    });
    expect(pushMock).toHaveBeenCalledWith("/online/room/ROOM2345");

    mounted.click("back-home");
    mounted.click("join-room-inline");
    expect(mounted.byTestId("join-error-inline")?.textContent).toContain("Enter a room code");
    const inlineCode = mounted.byTestId<HTMLInputElement>("join-code-inline")!;
    act(() => setValue(inlineCode, "ROOM2345"));
    act(() => {
      mounted!.byTestId("join-room-inline")!.click();
    });
    expect(pushMock).toHaveBeenCalledWith("/online/room/ROOM2345");

    mounted.click("watch-room");
    expect(mounted.byTestId("watch-entry-error")?.textContent).toContain("Enter a room code");
    const watchCode = mounted.byTestId<HTMLInputElement>("watch-room-code-input")!;
    act(() => setValue(watchCode, "ROOM2345"));
    act(() => {
      mounted!.byTestId("watch-room")!.click();
    });
    expect(pushMock).toHaveBeenCalledWith("/online/watch/ROOM2345");
  });
});

describe("OnlineHub non-beta access (#1209)", () => {
  it("hides Ranked and the leaderboard link and keeps Casual available", () => {
    const mounted = renderHub(OPTIONS, { betaAccess: false, modeParam: "ranked" });
    try {
      expect(mounted.byTestId("mode-casual")?.getAttribute("aria-checked")).toBe("true");
      expect(mounted.byTestId("mode-ranked")).toBeNull();
      expect(mounted.byTestId("leaderboard-link")).toBeNull();
      expect(mounted.byTestId("quick-match")?.textContent).toContain("Find Casual match");
      expect(mounted.container.textContent).not.toContain("Ranked");
    } finally {
      mounted.unmount();
    }
  });
});
