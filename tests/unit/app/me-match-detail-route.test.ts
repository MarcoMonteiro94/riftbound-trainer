import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const getSessionUser = vi.fn();
vi.mock("@/lib/auth/server", () => ({ getSessionUser: () => getSessionUser() }));
const getDb = vi.fn();
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));
const getUserMatchDetail = vi.fn();
vi.mock("@/lib/db/user-stats", () => ({
  getUserMatchDetail: (...args: unknown[]) => getUserMatchDetail(...args),
}));

const { GET } = await import("@/app/api/me/matches/[id]/route");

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
const DETAIL = {
  matchId: MATCH_ID,
  mode: "ranked",
  result: "win",
  opponent: { displayName: "Rival Two" },
  yourDeck: { name: "Annie", legend: "Annie", champion: "Annie", source: "saved" },
  opponentDeck: { name: "Garen", legend: "Garen", champion: "Garen" },
  durationMs: 90_000,
  startedAt: "2026-12-20T10:00:00.000Z",
  finishedAt: "2026-12-20T10:01:30.000Z",
  reason: "victory",
  ratingDelta: 16,
  season: "2026-12",
  ratings: {
    you: { before: 1200, after: 1216 },
    opponent: { before: 1200, after: 1184 },
  },
};

beforeEach(() => {
  getSessionUser.mockReset();
  getDb.mockReset();
  getUserMatchDetail.mockReset();
  getDb.mockReturnValue(DB);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function request(path = `/api/me/matches/${MATCH_ID}`) {
  return new Request(`http://localhost${path}`);
}

function context(id = MATCH_ID) {
  return { params: Promise.resolve({ id }) };
}

describe("GET /api/me/matches/[id] (#1100)", () => {
  it("returns 401 unauthorized for guests and never touches the repository", async () => {
    getSessionUser.mockResolvedValue(null);
    const response = await GET(request(), context());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "unauthorized",
      message: "Sign in to continue.",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getUserMatchDetail).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns 403 beta_required for new non-beta accounts without touching the database (#1209)", async () => {
    getSessionUser.mockResolvedValue({
      ...VIEWER,
      createdAt: "2027-01-01T00:00:00.000Z",
    });
    const response = await GET(request(), context());
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "beta_required",
      message: "This feature is coming soon.",
    });
    expect(getUserMatchDetail).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns 404 for a malformed match id without querying the database", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    for (const id of ["not-a-uuid", "m1", `${MATCH_ID}0`]) {
      const response = await GET(request(`/api/me/matches/${id}`), context(id));
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "not_found" });
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    expect(getUserMatchDetail).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing or foreign match using the session account only", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    getUserMatchDetail.mockResolvedValue(null);
    const response = await GET(
      request(`/api/me/matches/${MATCH_ID}?accountId=${OTHER_ID}`),
      context(),
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "not_found" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getUserMatchDetail).toHaveBeenCalledWith(DB, {
      accountId: VIEWER_ID,
      matchId: MATCH_ID,
    });
  });

  it("returns the participant detail with no-store and no account/email leakage", async () => {
    getSessionUser.mockResolvedValue(VIEWER);
    getUserMatchDetail.mockResolvedValue(DETAIL);
    const response = await GET(request(), context());
    expect(response.status).toBe(200);
    expect(getUserMatchDetail).toHaveBeenCalledWith(DB, {
      accountId: VIEWER_ID,
      matchId: MATCH_ID,
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual(DETAIL);
    const text = JSON.stringify(body);
    expect(text).not.toContain(VIEWER.email);
    expect(text).not.toContain(VIEWER_ID);
    expect(text).not.toContain(OTHER_ID);
    expect(text).not.toContain("accountId");
    expect(text).not.toContain("p1AccountId");
  });

  it("returns a generic 500 when the repository fails without leaking details", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getSessionUser.mockResolvedValue(VIEWER);
    getUserMatchDetail.mockRejectedValue(
      new Error("connection refused postgresql://secret@db.internal"),
    );
    const response = await GET(request(), context());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal_error" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(errorSpy).toHaveBeenCalled();
    const logged = errorSpy.mock.calls.flat().map(String).join(" ");
    expect(logged).toContain("user_match_detail_query_failed");
    expect(logged).not.toContain("secret");
    expect(logged).not.toContain(VIEWER.email);
    expect(logged).not.toContain(VIEWER_ID);
  });
});
