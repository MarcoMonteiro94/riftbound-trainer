import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const getSessionUser = vi.fn();
vi.mock("@/lib/auth/server", () => ({ getSessionUser: () => getSessionUser() }));
const getDb = vi.fn();
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));
const listUserMatches = vi.fn();
vi.mock("@/lib/db/user-stats", () => ({
  listUserMatches: (...args: unknown[]) => listUserMatches(...args),
}));

const { GET } = await import("@/app/api/me/matches/route");

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const VIEWER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const MATCH_ID = "10000000-0000-4000-8000-000000000001";
const VIEWER = {
  id: VIEWER_ID,
  email: "viewer@riftbound.gg",
  displayName: "Viewer",
  createdAt: "2026-01-01T00:00:00.000Z",
};
const DB = { marker: "db" };
const PAGE = {
  items: [
    {
      matchId: MATCH_ID,
      mode: "ranked",
      result: "win",
      opponent: { displayName: "Player" },
      yourDeck: { name: "Annie", legend: "Annie", champion: "Annie", source: "starter" },
      opponentDeck: { name: "Garen", legend: "Garen", champion: "Garen" },
      durationMs: 90_000,
      startedAt: "2026-12-20T10:00:00.000Z",
      finishedAt: "2026-12-20T10:01:30.000Z",
      reason: "victory",
      ratingDelta: 16,
      season: "2026-12",
    },
  ],
  nextCursor: null,
};

beforeEach(() => {
  getSessionUser.mockReset();
  getDb.mockReset();
  listUserMatches.mockReset();
  getDb.mockReturnValue(DB);
  vi.spyOn(Date, "now").mockReturnValue(NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const request = (path = "/api/me/matches") => new Request(`http://localhost${path}`);

describe("GET /api/me/matches (#1100)", () => {
  it("returns 401 unauthorized for guests and never touches the repository", async () => {
    getSessionUser.mockResolvedValue(null);
    const response = await GET(request());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "unauthorized",
      message: "Sign in to continue.",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(listUserMatches).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("uses only the session account and ignores accountId/userId query params", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    listUserMatches.mockResolvedValue(PAGE);
    const response = await GET(request(`/api/me/matches?accountId=${OTHER_ID}&userId=${OTHER_ID}`));
    expect(response.status).toBe(200);
    expect(listUserMatches).toHaveBeenCalledWith(DB, {
      accountId: VIEWER_ID,
      mode: "all",
      range: { period: "all", season: null, startMs: null, endMs: null },
      season: null,
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual(PAGE);
    expect(JSON.stringify(body)).not.toContain(OTHER_ID);
    expect(JSON.stringify(body)).not.toContain(VIEWER.email);
  });

  it("passes mode, period/season, limit and the decoded cursor through", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    listUserMatches.mockResolvedValue({ ...PAGE, nextCursor: "next" });
    const cursor = Buffer.from(JSON.stringify({ v: 1, t: NOW, m: MATCH_ID })).toString("base64url");
    const response = await GET(
      request(`/api/me/matches?mode=ranked&period=season&season=2027-01&limit=5&cursor=${cursor}`),
    );
    expect(response.status).toBe(200);
    expect(listUserMatches).toHaveBeenCalledWith(DB, {
      accountId: VIEWER_ID,
      mode: "ranked",
      range: { period: "all", season: null, startMs: null, endMs: null },
      season: "2027-01",
      legend: null,
      cursor: { finishedAt: NOW, matchId: MATCH_ID },
      limit: 5,
    });
    expect((await response.json()).nextCursor).toBe("next");

    listUserMatches.mockClear();
    const direct = await GET(request("/api/me/matches?season=2026-11"));
    expect(direct.status).toBe(200);
    expect(listUserMatches).toHaveBeenCalledWith(DB, {
      accountId: VIEWER_ID,
      mode: "all",
      range: { period: "all", season: null, startMs: null, endMs: null },
      season: "2026-11",
      legend: null,
      cursor: null,
      limit: 20,
    });
  });

  it("resolves the 30d window from the request clock", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    listUserMatches.mockResolvedValue({ items: [], nextCursor: null });
    const response = await GET(request("/api/me/matches?period=30d&mode=casual"));
    expect(response.status).toBe(200);
    expect(listUserMatches).toHaveBeenCalledWith(DB, {
      accountId: VIEWER_ID,
      mode: "casual",
      range: {
        period: "30d",
        season: null,
        startMs: NOW - 30 * 86_400_000,
        endMs: NOW,
      },
      season: null,
      legend: null,
      cursor: null,
      limit: 20,
    });
  });

  it("passes the legend filter through and rejects an empty legend with 400", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    listUserMatches.mockResolvedValue(PAGE);
    const ok = await GET(request("/api/me/matches?legend=Annie%20-%20Dark%20Child"));
    expect(ok.status).toBe(200);
    expect(listUserMatches).toHaveBeenCalledWith(DB, {
      accountId: VIEWER_ID,
      mode: "all",
      range: { period: "all", season: null, startMs: null, endMs: null },
      season: null,
      legend: "Annie - Dark Child",
      cursor: null,
      limit: 20,
    });
    listUserMatches.mockClear();
    const bad = await GET(request("/api/me/matches?legend=%20%20"));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({
      error: "invalid_request",
      message: "Legend must be a non-empty value.",
    });
    expect(listUserMatches).not.toHaveBeenCalled();
  });

  it.each([
    ["mode=other", "Mode must be one of: all, casual, ranked."],
    ["period=1y", "Period must be one of: 7d, 30d, season, all."],
    ["season=2026-13", "Season must use YYYY-MM (for example 2026-12)."],
    ["period=season&season=0000-01", "Season must use YYYY-MM (for example 2026-12)."],
    ["limit=0", "Limit must be a whole number from 1 to 100."],
    ["limit=101", "Limit must be a whole number from 1 to 100."],
    ["cursor=bad", "Invalid cursor."],
  ])("returns 400 invalid_request for %s", async (query, expected) => {
    getSessionUser.mockResolvedValue(VIEWER);
    const response = await GET(request(`/api/me/matches?${query}`));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe("invalid_request");
    expect(body.message).toBe(expected);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(listUserMatches).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns 400 for a cursor whose match id is not a UUID", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    const cursor = Buffer.from(JSON.stringify({ v: 1, t: NOW, m: "m1" })).toString("base64url");
    const response = await GET(request(`/api/me/matches?cursor=${cursor}`));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "invalid_request",
      message: "Invalid cursor.",
    });
    expect(listUserMatches).not.toHaveBeenCalled();
  });

  it("returns a generic 500 when the repository fails without leaking details", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getSessionUser.mockResolvedValue(VIEWER);
    listUserMatches.mockRejectedValue(
      new Error("connection refused postgresql://secret@db.internal"),
    );
    const response = await GET(request());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal_error" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(errorSpy).toHaveBeenCalled();
    const logged = errorSpy.mock.calls.flat().map(String).join(" ");
    expect(logged).toContain("user_matches_query_failed");
    expect(logged).not.toContain("secret");
    expect(logged).not.toContain(VIEWER.email);
    expect(logged).not.toContain(VIEWER_ID);
  });
});
