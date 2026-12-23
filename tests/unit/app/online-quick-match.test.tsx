// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayDeckView } from "@/app/play/play-decks";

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

describe("onlineDeckOptions", () => {
  it("maps art, issues and editor links, keeping invalid saved decks unless legalOnly", () => {
    expect(onlineDeckOptions(DECKS)).toEqual([...OPTIONS, INVALID_OPTION]);
    expect(onlineDeckOptions(DECKS, { legalOnly: true })).toEqual(OPTIONS);
  });

  it("opens the room-with-a-friend links on the Play table, with seed and account name", async () => {
    loadDeckCatalogMock.mockResolvedValue({ decks: DECKS, unavailable: false });
    getViewerMock.mockResolvedValueOnce({
      user: { id: "u1", email: "marco@riftbound.gg", displayName: "Marco" },
      profile: { displayName: null },
      premium: false,
    });
    const element = (await OnlinePage({
      searchParams: Promise.resolve({ seed: "7" }),
    })) as { type: unknown; props: Record<string, unknown> };
    expect(element.type).toBe(PlayScreen);
    expect(element.props.initialMode).toBe("friend");
    expect(element.props.seed).toBe(7);
    expect(element.props.account).toMatchObject({ name: "Marco", authToken: "test-token" });
  });

  it.each([{ view: "room" }, { notice: "room-closed" }, { notice: "create-room" }])(
    "keeps the old link %o in Friend mode",
    async (searchParams) => {
      loadDeckCatalogMock.mockResolvedValue({ decks: DECKS, unavailable: false });
      const element = (await OnlinePage({
        searchParams: Promise.resolve(searchParams),
      })) as { props: Record<string, unknown> };
      expect(element.props.initialMode).toBe("friend");
    },
  );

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
      props: { code?: string; accountName?: string; betaAccess?: boolean };
    };
    expect(element.props.code).toBe("ROOM2345");
    expect(element.props.accountName).toBe("Marco");
    expect(element.props.betaAccess).toBe(true);
  });
});
