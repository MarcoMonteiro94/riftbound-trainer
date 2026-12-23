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
vi.mock("@/lib/sim/online/connection", () => ({
  connectOnline: (options: unknown) => connectOnlineMock(options),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), refresh: vi.fn() }),
}));

const { onlineDeckOptions } = await import("@/app/online/online-decks");
const { OnlineHub } = await import("@/app/online/online-hub");
const { PlayScreen } = await import("@/app/play/play-screen");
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

beforeEach(() => {
  pushMock.mockReset();
  window.localStorage.clear();
  window.sessionStorage.clear();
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

  it("the /online room-with-a-friend view passes decks and the real account name", async () => {
    loadDeckCatalogMock.mockResolvedValue({ decks: DECKS, unavailable: false });
    getViewerMock.mockResolvedValueOnce({
      user: { id: "u1", email: "marco@riftbound.gg", displayName: "Marco" },
      profile: { displayName: null },
      premium: false,
    });
    const element = (await OnlinePage({
      searchParams: Promise.resolve({ seed: "7" }),
    })) as { props: Record<string, unknown> };
    expect(element.props.decks).toEqual([...OPTIONS, INVALID_OPTION]);
    expect(element.props.seedParam).toBe("7");
    expect(element.props.authToken).toBe("test-token");
    expect(element.props.account).toEqual({ kind: "signed-in", name: "Marco" });
    expect(element.props.accountId).toBe("test");
  });

  it.each([
    [undefined, "casual"],
    ["ranked", "ranked"],
  ])("opens /online?mode=%s on the Play table in %s", async (mode, initialMode) => {
    loadDeckCatalogMock.mockResolvedValue({ decks: DECKS, unavailable: false });
    const element = (await OnlinePage({
      searchParams: Promise.resolve(mode === undefined ? {} : { mode }),
    })) as { type: unknown; props: Record<string, unknown> };
    expect(element.type).toBe(PlayScreen);
    expect(element.props.route).toBe("online");
    expect(element.props.initialMode).toBe(initialMode);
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

describe("OnlineHub room with a friend", () => {
  let mounted: ReturnType<typeof renderHub> | null = null;

  afterEach(() => {
    mounted?.unmount();
    mounted = null;
  });

  it("shows the friend and watch cards for the signed-in account", () => {
    mounted = renderHub();
    expect(mounted.container.querySelector("h1")?.textContent).toBe("Play online");
    expect(mounted.byTestId("account-chip")?.getAttribute("data-account")).toBe("signed-in");
    expect(mounted.byTestId("account-chip")?.textContent).toContain("Player");
    expect(mounted.byTestId("account-signin")).toBeNull();
    expect(mounted.container.textContent).toContain("Private room");
    expect(mounted.container.textContent).toContain("Watch a match");
    expect(mounted.byTestId("join-code-inline")).not.toBeNull();
    expect(mounted.byTestId("watch-room-code-input")).not.toBeNull();
    expect(mounted.byTestId("quick-match")).toBeNull();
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
