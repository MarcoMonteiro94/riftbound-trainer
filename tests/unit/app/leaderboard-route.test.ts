import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const getSessionUser = vi.fn();
vi.mock("@/lib/auth/server", () => ({ getSessionUser: () => getSessionUser() }));
const getDb = vi.fn();
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));
const getRankedLeaderboard = vi.fn();
vi.mock("@/lib/db/leaderboard", () => ({
  getRankedLeaderboard: (...args: unknown[]) => getRankedLeaderboard(...args),
}));

const { GET } = await import("@/app/api/leaderboard/route");

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const VIEWER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "viewer@riftbound.gg",
  displayName: "Viewer",
  createdAt: "2026-01-01T00:00:00.000Z",
};
const DB = { marker: "db" };
const PAYLOAD = {
  season: "2026-12",
  currentSeason: "2026-12",
  seasons: ["2026-12"],
  entries: [
    {
      rank: 1,
      displayName: "Player One",
      rating: 1350,
      peakRating: 1380,
      games: 12,
      wins: 8,
      losses: 4,
    },
  ],
  me: null,
};

beforeEach(() => {
  getSessionUser.mockReset();
  getDb.mockReset();
  getRankedLeaderboard.mockReset();
  getDb.mockReturnValue(DB);
  vi.spyOn(Date, "now").mockReturnValue(NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const request = (path = "/api/leaderboard") => new Request(`http://localhost${path}`);

describe("GET /api/leaderboard (#1048)", () => {
  it("returns 401 unauthorized for guests and never touches the repository", async () => {
    getSessionUser.mockResolvedValue(null);
    const response = await GET(request("/api/leaderboard?season=2026-12"));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "unauthorized",
      message: "Sign in to continue.",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getRankedLeaderboard).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns 403 beta_required for new non-beta accounts without touching the database (#1209)", async () => {
    getSessionUser.mockResolvedValue({
      ...VIEWER,
      createdAt: "2027-01-01T00:00:00.000Z",
    });
    const response = await GET(request("/api/leaderboard"));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "beta_required",
      message: "This feature is coming soon.",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getRankedLeaderboard).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns 200 with the current season, private cache headers and session-based iam", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    getRankedLeaderboard.mockResolvedValue(PAYLOAD);
    const response = await GET(
      request("/api/leaderboard?accountId=22222222-2222-4222-8222-222222222222"),
    );
    expect(response.status).toBe(200);
    expect(getRankedLeaderboard).toHaveBeenCalledWith(DB, {
      season: "2026-12",
      currentSeason: "2026-12",
      limit: 50,
      viewerAccountId: VIEWER.id,
    });
    expect(response.headers.get("cache-control")).toBe("private, max-age=30, must-revalidate");
    expect(response.headers.get("vary")).toContain("Cookie");
    const body = await response.json();
    expect(body).toEqual(PAYLOAD);
    const text = JSON.stringify(body);
    expect(text).not.toContain(VIEWER.email);
    expect(text).not.toContain(VIEWER.id);
    expect(text).not.toContain("accountId");
  });

  it("supports an explicit past season and bounded limit", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    getRankedLeaderboard.mockResolvedValue({
      ...PAYLOAD,
      season: "2025-01",
      me: PAYLOAD.entries[0],
    });
    const response = await GET(request("/api/leaderboard?season=2025-01&limit=10"));
    expect(response.status).toBe(200);
    expect(getRankedLeaderboard).toHaveBeenCalledWith(DB, {
      season: "2025-01",
      currentSeason: "2026-12",
      limit: 10,
      viewerAccountId: VIEWER.id,
    });
    expect((await response.json()).me.rank).toBe(1);
  });

  it("accepts limit=500", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    getRankedLeaderboard.mockResolvedValue(PAYLOAD);
    const response = await GET(request("/api/leaderboard?limit=500"));
    expect(response.status).toBe(200);
    expect(getRankedLeaderboard).toHaveBeenCalledWith(DB, {
      season: "2026-12",
      currentSeason: "2026-12",
      limit: 500,
      viewerAccountId: VIEWER.id,
    });
  });

  it.each([
    ["season=2026-13", "YYYY-MM"],
    ["season=0000-01", "YYYY-MM"],
    ["season=", "YYYY-MM"],
    ["limit=0", "1 to 500"],
    ["limit=501", "1 to 500"],
    ["limit=abc", "1 to 500"],
  ])("returns 400 invalid_request for %s", async (query, expected) => {
    getSessionUser.mockResolvedValue(VIEWER);
    const response = await GET(request(`/api/leaderboard?${query}`));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe("invalid_request");
    expect(body.message).toContain(expected);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getRankedLeaderboard).not.toHaveBeenCalled();
  });

  it("returns a generic 500 when the repository fails without leaking details", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getSessionUser.mockResolvedValue(VIEWER);
    getRankedLeaderboard.mockRejectedValue(
      new Error("connection refused postgresql://secret@db.internal"),
    );
    const response = await GET(request("/api/leaderboard"));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal_error" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(errorSpy).toHaveBeenCalled();
    const logged = errorSpy.mock.calls.flat().map(String).join(" ");
    expect(logged).toContain("leaderboard_query_failed");
    expect(logged).not.toContain("secret");
    expect(logged).not.toContain(VIEWER.email);
    expect(logged).not.toContain(VIEWER.id);
  });
});
