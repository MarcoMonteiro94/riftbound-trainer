import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const getSessionUser = vi.fn();
vi.mock("@/lib/auth/server", () => ({ getSessionUser: () => getSessionUser() }));
const getDb = vi.fn();
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));
const listSavedDecks = vi.fn();
vi.mock("@/lib/db/decks", () => ({
  listSavedDecks: (...args: unknown[]) => listSavedDecks(...args),
}));

const { GET: getPack } = await import("@/app/api/offline/pack/route");
const { GET: getCatalog } = await import("@/app/api/offline/catalog/route");

const VIEWER_ID = "11111111-1111-4111-8111-111111111111";
const DECK_ID = "deadbeef-0000-4000-8000-000000000001";
const OTHER_DECK_ID = "deadbeef-0000-4000-8000-000000000002";
const VIEWER = {
  id: VIEWER_ID,
  email: "viewer@riftbound.gg",
  displayName: "Viewer",
};
const DB = { marker: "db" };
const SAVED_DECK = {
  id: DECK_ID,
  name: "Secret Deck",
  legend: "Annie - Dark Child",
  champion: "Annie - Fiery",
  format: "standard",
  isLegal: true,
  createdAt: new Date("2026-12-20T00:00:00Z"),
  updatedAt: new Date("2026-12-20T00:00:00Z"),
  list: {
    legend: "Annie - Dark Child",
    champion: "Annie - Fiery",
    mainDeck: [{ name: "Incinerate", count: 3 }],
    runes: [{ name: "Fury Rune", count: 6 }],
    battlefields: ["Void Gate"],
  },
};

beforeEach(() => {
  getSessionUser.mockReset();
  getDb.mockReset();
  listSavedDecks.mockReset();
  getDb.mockReturnValue(DB);
  getSessionUser.mockResolvedValue(VIEWER);
  listSavedDecks.mockResolvedValue([SAVED_DECK]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const request = (path: string) => new Request(`http://localhost${path}`);

describe("GET /api/offline/pack (#1118)", () => {
  it("returns 401 unauthorized with no-store for guests and never touches the database", async () => {
    getSessionUser.mockResolvedValue(null);
    const response = await getPack(request(`/api/offline/pack?p1=${DECK_ID}`));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "unauthorized",
      message: "Sign in to continue.",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(listSavedDecks).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns the saved deck pack with private no-store cache headers", async () => {
    const response = await getPack(request(`/api/offline/pack?p1=${DECK_ID}&p2=${OTHER_DECK_ID}`));
    expect(response.status).toBe(200);
    expect(listSavedDecks).toHaveBeenCalledWith(DB, VIEWER_ID);
    const cacheControl = response.headers.get("cache-control") ?? "";
    expect(cacheControl).toContain("private");
    expect(cacheControl).toContain("no-store");
    expect(cacheControl).not.toContain("public");
    expect(cacheControl).not.toContain("max-age");
    const body = (await response.json()) as { deckIds: string[]; cardNames: string[] };
    expect(body.deckIds).toEqual([DECK_ID, OTHER_DECK_ID]);
    expect(body.cardNames).toEqual(
      expect.arrayContaining(["Annie - Dark Child", "Annie - Fiery", "Incinerate", "Fury Rune"]),
    );
  });

  it("resolves tournament deck cards into the pack without touching the database", async () => {
    const response = await getPack(
      request("/api/offline/pack?p1=azir-emperor-of-the-sands&p2=diana-scorn-of-the-moon"),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      deckIds: string[];
      cardNames: string[];
      imageUrls: string[];
    };
    expect(body.deckIds).toEqual(["azir-emperor-of-the-sands", "diana-scorn-of-the-moon"]);
    expect(body.cardNames).toEqual(
      expect.arrayContaining([
        "Azir - Emperor of the Sands",
        "Azir - Sovereign",
        "Doran's Shield",
        "Calm Rune",
        "Seat of Power",
        "Diana - Scorn of the Moon",
        "Diana - Lunari",
        "Hwei - Brooding Painter",
        "Sandswept Tomb",
      ]),
    );
    expect(body.imageUrls.length).toBeGreaterThan(10);
    expect(listSavedDecks).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("keeps the public catalog cacheable", async () => {
    const response = await getCatalog();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
  });
});
