import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const getSessionUser = vi.fn();
vi.mock("@/lib/auth/server", () => ({ getSessionUser: () => getSessionUser() }));
const getDb = vi.fn();
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));
const getGlobalStats = vi.fn();
vi.mock("@/lib/db/global-stats", () => ({
  getGlobalStats: (...args: unknown[]) => getGlobalStats(...args),
}));

const { GET } = await import("@/app/api/stats/global/route");

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const VIEWER_A = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "viewer@riftbound.gg",
  displayName: "Viewer",
  createdAt: "2026-01-01T00:00:00.000Z",
};
const VIEWER_B = {
  id: "22222222-2222-4222-8222-222222222222",
  email: "other@riftbound.gg",
  displayName: "Other",
  createdAt: "2026-01-01T00:00:00.000Z",
};
const DB = { marker: "db" };

const PAYLOAD = {
  period: "all",
  season: null,
  mode: "all",
  currentSeason: "2026-12",
  periodLabel: "All time (UTC)",
  totals: {
    matches: 1,
    activePlayers: 2,
    games: 2,
    wins: 1,
    losses: 1,
    winRate: null,
    lowSample: true,
    notice: "Not enough games yet",
  },
  byMode: {
    casual: { matches: 1, activePlayers: 2 },
    ranked: { matches: 0, activePlayers: 0 },
  },
  legends: [],
  champions: [],
  deckPairs: [],
  topDecks: [],
  rankedDistribution: null,
};

beforeEach(() => {
  getSessionUser.mockReset();
  getDb.mockReset();
  getGlobalStats.mockReset();
  getDb.mockReturnValue(DB);
  vi.spyOn(Date, "now").mockReturnValue(NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const request = (path = "/api/stats/global") => new Request(`http://localhost${path}`);

describe("GET /api/stats/global (#1102)", () => {
  it("returns 401 unauthorized for guests without touching the database", async () => {
    getSessionUser.mockResolvedValue(null);
    const response = await GET(request("/api/stats/global?period=7d"));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "unauthorized",
      message: "Sign in to continue.",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getGlobalStats).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns 403 beta_required for new non-beta accounts without touching the database (#1209)", async () => {
    getSessionUser.mockResolvedValue({
      ...VIEWER_A,
      createdAt: "2027-01-01T00:00:00.000Z",
    });
    const response = await GET(request("/api/stats/global?period=7d"));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "beta_required",
      message: "This feature is coming soon.",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getGlobalStats).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns aggregated stats with private short cache headers and session-independent filters", async () => {
    getSessionUser.mockResolvedValue(VIEWER_A);
    getGlobalStats.mockResolvedValue(PAYLOAD);
    const response = await GET(
      request("/api/stats/global?accountId=22222222-2222-4222-8222-222222222222&userId=abc"),
    );
    expect(response.status).toBe(200);
    expect(getGlobalStats).toHaveBeenCalledWith(DB, {
      period: "all",
      season: null,
      mode: "all",
      startMs: null,
      endMs: null,
      currentSeason: "2026-12",
      rankedSeason: "2026-12",
    });
    expect(response.headers.get("cache-control")).toBe("private, max-age=30, must-revalidate");
    expect(response.headers.get("vary")).toBe("Cookie");
    const body = await response.json();
    expect(body).toEqual(PAYLOAD);
    const text = JSON.stringify(body);
    expect(text).not.toContain(VIEWER_A.email);
    expect(text).not.toContain(VIEWER_A.id);
    expect(text).not.toContain("accountId");
    expect(getGlobalStats).not.toHaveBeenCalledWith(
      DB,
      expect.objectContaining({ viewerAccountId: expect.anything() }),
    );
  });

  it("passes period/season/mode through to the same repository for every user without mixing identity", async () => {
    getSessionUser.mockResolvedValue(VIEWER_A);
    getGlobalStats.mockResolvedValue(PAYLOAD);
    await GET(request("/api/stats/global?period=season&season=2026-11&mode=ranked"));
    const firstArgs = getGlobalStats.mock.calls[0];
    expect(firstArgs?.[1]).toEqual({
      period: "season",
      season: "2026-11",
      mode: "ranked",
      startMs: Date.UTC(2026, 10, 1, 0, 0, 0),
      endMs: Date.UTC(2026, 11, 1, 0, 0, 0) - 1,
      currentSeason: "2026-12",
      rankedSeason: "2026-11",
    });

    getSessionUser.mockResolvedValue(VIEWER_B);
    const second = await GET(request("/api/stats/global?period=season&season=2026-11&mode=ranked"));
    expect(second.status).toBe(200);
    expect(getGlobalStats.mock.calls[1]?.[1]).toEqual(firstArgs?.[1]);
    expect(second.headers.get("cache-control")).toBe("private, max-age=30, must-revalidate");
    expect(second.headers.get("vary")).toBe("Cookie");
  });

  it("supports rolling UTC windows with a fixed clock", async () => {
    getSessionUser.mockResolvedValue(VIEWER_A);
    getGlobalStats.mockResolvedValue(PAYLOAD);
    const response = await GET(request("/api/stats/global?period=7d&mode=casual"));
    expect(response.status).toBe(200);
    expect(getGlobalStats).toHaveBeenCalledWith(DB, {
      period: "7d",
      season: null,
      mode: "casual",
      startMs: NOW - 7 * 86_400_000,
      endMs: NOW,
      currentSeason: "2026-12",
      rankedSeason: "2026-12",
    });
  });

  it.each([
    ["period=year", "Period must be one of"],
    ["season=2026-13", "YYYY-MM"],
    ["period=season&season=0000-01", "YYYY-MM"],
    ["mode=bogus", "Mode must be one of"],
    ["period=season&season=bad", "YYYY-MM"],
  ])("returns 400 invalid_request for %s", async (query, expected) => {
    getSessionUser.mockResolvedValue(VIEWER_A);
    const response = await GET(request(`/api/stats/global?${query}`));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe("invalid_request");
    expect(body.message).toContain(expected);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getGlobalStats).not.toHaveBeenCalled();
  });

  it("returns a generic 500 when the repository fails without leaking details", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getSessionUser.mockResolvedValue(VIEWER_A);
    getGlobalStats.mockRejectedValue(
      new Error("connection refused postgresql://secret@db.internal"),
    );
    const response = await GET(request("/api/stats/global"));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal_error" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(errorSpy).toHaveBeenCalled();
    const logged = errorSpy.mock.calls.flat().map(String).join(" ");
    expect(logged).toContain("global_stats_query_failed");
    expect(logged).not.toContain("secret");
    expect(logged).not.toContain(VIEWER_A.email);
    expect(logged).not.toContain(VIEWER_A.id);
  });
});
