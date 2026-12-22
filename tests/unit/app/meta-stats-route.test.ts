import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const getSessionUser = vi.fn();
vi.mock("@/lib/auth/server", () => ({ getSessionUser: () => getSessionUser() }));
const getDb = vi.fn();
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));
const getMetaOverview = vi.fn();
const getMetaLegendDetail = vi.fn();
vi.mock("@/lib/db/meta-stats", () => ({
  getMetaOverview: (...args: unknown[]) => getMetaOverview(...args),
  getMetaLegendDetail: (...args: unknown[]) => getMetaLegendDetail(...args),
}));

const { GET: getOverview } = await import("@/app/api/stats/meta/route");
const { GET: getLegendDetail } = await import("@/app/api/stats/meta/legend/route");

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const LEGEND = "Annie - Dark Child";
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

const FILTERS = {
  period: "all",
  season: null,
  mode: "all",
  periodLabel: "All time (UTC)",
  updatedAt: "2026-12-20T12:00:00.000Z",
} as const;
const OVERVIEW_PAYLOAD = {
  ...FILTERS,
  matches: 1,
  players: 2,
  legends: [],
  cells: [],
  mirrors: [],
};
const DETAIL_PAYLOAD = {
  ...FILTERS,
  legend: LEGEND,
  lists: 0,
  cards: [],
  battlefields: [],
  hands: { tracked: 0, keptAll: 0, cards: [] },
  popularDecks: [],
};

beforeEach(() => {
  getSessionUser.mockReset();
  getDb.mockReset();
  getMetaOverview.mockReset();
  getMetaLegendDetail.mockReset();
  getDb.mockReturnValue(DB);
  vi.spyOn(Date, "now").mockReturnValue(NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const request = (path: string) => new Request(`http://localhost${path}`);

describe("GET /api/stats/meta (#1289)", () => {
  it("returns 401 for guests and 403 for non-beta accounts without touching the database", async () => {
    getSessionUser.mockResolvedValue(null);
    const guest = await getOverview(request("/api/stats/meta?period=7d"));
    expect(guest.status).toBe(401);
    expect(await guest.json()).toEqual({ error: "unauthorized", message: "Sign in to continue." });
    expect(guest.headers.get("cache-control")).toBe("no-store");
    expect(getMetaOverview).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();

    getSessionUser.mockResolvedValue({ ...VIEWER_A, createdAt: "2027-01-01T00:00:00.000Z" });
    const gated = await getOverview(request("/api/stats/meta?period=7d"));
    expect(gated.status).toBe(403);
    expect(await gated.json()).toEqual({
      error: "beta_required",
      message: "This feature is coming soon.",
    });
    expect(getMetaOverview).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("passes period/season/mode through with private short cache and ignores identity params", async () => {
    getSessionUser.mockResolvedValue(VIEWER_A);
    getMetaOverview.mockResolvedValue(OVERVIEW_PAYLOAD);
    const response = await getOverview(
      request(`/api/stats/meta?period=season&season=2026-11&mode=ranked&accountId=${VIEWER_B.id}`),
    );
    expect(response.status).toBe(200);
    expect(getMetaOverview).toHaveBeenCalledWith(DB, {
      period: "season",
      season: "2026-11",
      mode: "ranked",
      startMs: Date.UTC(2026, 10, 1, 0, 0, 0),
      endMs: Date.UTC(2026, 11, 1, 0, 0, 0) - 1,
      currentSeason: "2026-12",
      rankedSeason: "2026-11",
    });
    expect(response.headers.get("cache-control")).toBe("private, max-age=30, must-revalidate");
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(await response.json()).toEqual(OVERVIEW_PAYLOAD);
  });

  it("returns the same filters for every user without mixing identity", async () => {
    getMetaOverview.mockResolvedValue(OVERVIEW_PAYLOAD);
    getSessionUser.mockResolvedValue(VIEWER_A);
    await getOverview(request("/api/stats/meta?period=7d&mode=casual"));
    getSessionUser.mockResolvedValue(VIEWER_B);
    const second = await getOverview(request("/api/stats/meta?period=7d&mode=casual"));
    expect(second.status).toBe(200);
    expect(getMetaOverview.mock.calls[0]?.[1]).toEqual(getMetaOverview.mock.calls[1]?.[1]);
    expect(getMetaOverview.mock.calls[0]?.[1]).toEqual({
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
  ])("returns 400 invalid_request for %s", async (query, expected) => {
    getSessionUser.mockResolvedValue(VIEWER_A);
    const response = await getOverview(request(`/api/stats/meta?${query}`));
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe("invalid_request");
    expect(body.message).toContain(expected);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getMetaOverview).not.toHaveBeenCalled();
  });

  it("returns a generic 500 without leaking details", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getSessionUser.mockResolvedValue(VIEWER_A);
    getMetaOverview.mockRejectedValue(
      new Error("connection refused postgresql://secret@db.internal"),
    );
    const response = await getOverview(request("/api/stats/meta"));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal_error" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    const logged = errorSpy.mock.calls.flat().map(String).join(" ");
    expect(logged).toContain("meta_stats_query_failed");
    expect(logged).not.toContain("secret");
    expect(logged).not.toContain(VIEWER_A.email);
  });
});

describe("GET /api/stats/meta/legend (#1289)", () => {
  it("returns 401 for guests and 403 for non-beta accounts without touching the database", async () => {
    getSessionUser.mockResolvedValue(null);
    const guest = await getLegendDetail(
      request(`/api/stats/meta/legend?legend=${encodeURIComponent(LEGEND)}`),
    );
    expect(guest.status).toBe(401);
    expect(getMetaLegendDetail).not.toHaveBeenCalled();

    getSessionUser.mockResolvedValue({ ...VIEWER_A, createdAt: "2027-01-01T00:00:00.000Z" });
    const gated = await getLegendDetail(
      request(`/api/stats/meta/legend?legend=${encodeURIComponent(LEGEND)}`),
    );
    expect(gated.status).toBe(403);
    expect(getMetaLegendDetail).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it.each([
    ["/api/stats/meta/legend", "missing legend"],
    ["/api/stats/meta/legend?legend=Not%20A%20Legend", "unknown legend"],
    [`/api/stats/meta/legend?legend=${encodeURIComponent(VIEWER_A.id)}`, "uuid is not a legend"],
  ])("returns 404 unknown_legend for %s (%s)", async (path) => {
    getSessionUser.mockResolvedValue(VIEWER_A);
    const response = await getLegendDetail(request(path));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "unknown_legend",
      message: "Unknown legend.",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(getMetaLegendDetail).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("returns 400 invalid_request before the legend lookup", async () => {
    getSessionUser.mockResolvedValue(VIEWER_A);
    const response = await getLegendDetail(
      request("/api/stats/meta/legend?legend=Annie&period=year"),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; message: string };
    expect(body.error).toBe("invalid_request");
    expect(body.message).toContain("Period must be one of");
    expect(getMetaLegendDetail).not.toHaveBeenCalled();
  });

  it("passes validated filters and the legend through with private short cache", async () => {
    getSessionUser.mockResolvedValue(VIEWER_A);
    getMetaLegendDetail.mockResolvedValue(DETAIL_PAYLOAD);
    const response = await getLegendDetail(
      request(
        `/api/stats/meta/legend?legend=${encodeURIComponent(LEGEND)}&period=season&season=2026-11&mode=ranked`,
      ),
    );
    expect(response.status).toBe(200);
    expect(getMetaLegendDetail).toHaveBeenCalledWith(
      DB,
      {
        period: "season",
        season: "2026-11",
        mode: "ranked",
        startMs: Date.UTC(2026, 10, 1, 0, 0, 0),
        endMs: Date.UTC(2026, 11, 1, 0, 0, 0) - 1,
        currentSeason: "2026-12",
        rankedSeason: "2026-11",
      },
      LEGEND,
    );
    expect(response.headers.get("cache-control")).toBe("private, max-age=30, must-revalidate");
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(await response.json()).toEqual(DETAIL_PAYLOAD);
  });

  it("returns a generic 500 without leaking details", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getSessionUser.mockResolvedValue(VIEWER_A);
    getMetaLegendDetail.mockRejectedValue(new Error("boom postgresql://secret@db.internal"));
    const response = await getLegendDetail(
      request(`/api/stats/meta/legend?legend=${encodeURIComponent(LEGEND)}`),
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal_error" });
    const logged = errorSpy.mock.calls.flat().map(String).join(" ");
    expect(logged).toContain("meta_legend_stats_query_failed");
    expect(logged).not.toContain("secret");
  });
});
