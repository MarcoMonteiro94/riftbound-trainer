import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const getSessionUser = vi.fn();
vi.mock("@/lib/auth/server", () => ({ getSessionUser: () => getSessionUser() }));
const getDb = vi.fn();
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));
const getUserStats = vi.fn();
vi.mock("@/lib/db/user-stats", () => ({
  getUserStats: (...args: unknown[]) => getUserStats(...args),
}));

const { GET } = await import("@/app/api/me/stats/route");

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const VIEWER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const VIEWER = {
  id: VIEWER_ID,
  email: "viewer@riftbound.gg",
  displayName: "Viewer",
  createdAt: "2026-01-01T00:00:00.000Z",
};
const DB = { marker: "db" };
const PAYLOAD = {
  games: 6,
  wins: 4,
  losses: 2,
  winRate: 4 / 6,
  streak: { kind: "win", length: 2 },
  byMode: {
    casual: { games: 2, wins: 1, losses: 1, winRate: 0.5 },
    ranked: { games: 4, wins: 3, losses: 1, winRate: 0.75 },
  },
  ranked: {
    season: "2026-12",
    rating: 1320,
    peakRating: 1340,
    games: 4,
    wins: 3,
    losses: 1,
    rank: 2,
  },
  topDecks: [
    {
      deckSource: "saved",
      deckId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      deckName: "Ranked Annie",
      legend: "Annie",
      champion: "Annie",
      games: 4,
      wins: 3,
      losses: 1,
      lowSample: true,
    },
  ],
};

beforeEach(() => {
  getSessionUser.mockReset();
  getDb.mockReset();
  getUserStats.mockReset();
  getDb.mockReturnValue(DB);
  vi.spyOn(Date, "now").mockReturnValue(NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const request = (path = "/api/me/stats") => new Request(`http://localhost${path}`);

describe("GET /api/me/stats (#1100/#1310)", () => {
  it("returns 401 unauthorized for guests and never touches the repository", async () => {
    getSessionUser.mockResolvedValue(null);
    const response = await GET(request());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "unauthorized",
      message: "Sign in to continue.",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getUserStats).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns 403 beta_required for new non-beta accounts without touching the database (#1209)", async () => {
    getSessionUser.mockResolvedValue({
      ...VIEWER,
      createdAt: "2027-01-01T00:00:00.000Z",
    });
    const response = await GET(request());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "beta_required",
      message: "This feature is coming soon.",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getUserStats).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns the session user's stats with no-store and the current UTC season", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    getUserStats.mockResolvedValue(PAYLOAD);
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(getUserStats).toHaveBeenCalledWith(DB, {
      accountId: VIEWER_ID,
      mode: "all",
      season: "2026-12",
      currentSeason: "2026-12",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual(PAYLOAD);
    const text = JSON.stringify(body);
    expect(text).not.toContain(VIEWER.email);
    expect(text).not.toContain(VIEWER_ID);
    expect(text).not.toContain(OTHER_ID);
    expect(text).not.toContain("accountId");
  });

  it("passes mode and season filters through and rejects invalid params with 400", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    getUserStats.mockResolvedValue(PAYLOAD);
    const filtered = await GET(request("/api/me/stats?mode=ranked&season=2026-11"));
    expect(filtered.status).toBe(200);
    expect(getUserStats).toHaveBeenLastCalledWith(DB, {
      accountId: VIEWER_ID,
      mode: "ranked",
      season: "2026-11",
      currentSeason: "2026-12",
    });
    const all = await GET(request("/api/me/stats?season=all&accountId=other"));
    expect(all.status).toBe(200);
    expect(getUserStats).toHaveBeenLastCalledWith(DB, {
      accountId: VIEWER_ID,
      mode: "all",
      season: "all",
      currentSeason: "2026-12",
    });

    getUserStats.mockClear();
    for (const [query, message] of [
      ["mode=other", "Mode must be one of: all, casual, ranked."],
      ["season=2026-13", "Season must be all or use YYYY-MM (for example 2026-12)."],
    ] as const) {
      const bad = await GET(request(`/api/me/stats?${query}`));
      expect(bad.status).toBe(400);
      expect(await bad.json()).toEqual({ error: "invalid_request", message });
      expect(bad.headers.get("cache-control")).toBe("no-store");
    }
    expect(getUserStats).not.toHaveBeenCalled();
  });

  it("returns a generic 500 when the repository fails without leaking details", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getSessionUser.mockResolvedValue(VIEWER);
    getUserStats.mockRejectedValue(new Error("connection refused postgresql://secret@db.internal"));
    const response = await GET(request());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal_error" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(errorSpy).toHaveBeenCalled();
    const logged = errorSpy.mock.calls.flat().map(String).join(" ");
    expect(logged).toContain("user_stats_query_failed");
    expect(logged).not.toContain("secret");
    expect(logged).not.toContain(VIEWER.email);
    expect(logged).not.toContain(VIEWER_ID);
  });
});
