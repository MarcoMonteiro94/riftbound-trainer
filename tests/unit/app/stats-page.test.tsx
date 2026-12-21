import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GlobalStatsPayload } from "@/lib/stats/global";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
const getSessionUser = vi.fn();
vi.mock("@/lib/auth/server", () => ({ getSessionUser: () => getSessionUser() }));
const getDb = vi.fn();
vi.mock("@/lib/db", () => ({ getDb: () => getDb() }));
const getGlobalStats = vi.fn();
vi.mock("@/lib/db/global-stats", () => ({
  getGlobalStats: (...args: unknown[]) => getGlobalStats(...args),
}));

const { default: StatsPage } = await import("@/app/stats/page");

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "viewer@riftbound.gg",
  displayName: "Viewer",
};
const DB = { marker: "db" };

const PAYLOAD: GlobalStatsPayload = {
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
  legends: [
    {
      legend: "Annie",
      games: 1,
      wins: 1,
      losses: 0,
      winRate: null,
      lowSample: true,
      notice: "Not enough games yet",
    },
  ],
  champions: [],
  deckPairs: [],
  topDecks: [],
  rankedDistribution: {
    season: "2026-12",
    totalPlayers: 0,
    buckets: [{ key: "under-1000", label: "Under 1000", minRating: 0, maxRating: 999, count: 0 }],
  },
};

const renderPage = async (searchParams: Record<string, string | string[] | undefined> = {}) =>
  renderToStaticMarkup(await StatsPage({ searchParams: Promise.resolve(searchParams) }));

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

describe("/stats page (#1102)", () => {
  it("redirects guests to the login screen with next=/stats", async () => {
    getSessionUser.mockResolvedValue(null);
    await expect(renderPage()).rejects.toThrow("NEXT_REDIRECT:/login?next=%2Fstats");
    expect(getDb).not.toHaveBeenCalled();
    expect(getGlobalStats).not.toHaveBeenCalled();
  });

  it("loads the default all-time all-mode aggregates and renders public stats only", async () => {
    getSessionUser.mockResolvedValue(USER);
    getGlobalStats.mockResolvedValue(PAYLOAD);
    const html = await renderPage();
    expect(getGlobalStats).toHaveBeenCalledWith(DB, {
      period: "all",
      season: null,
      mode: "all",
      startMs: null,
      endMs: null,
      currentSeason: "2026-12",
      rankedSeason: "2026-12",
    });
    expect(html).toContain("Global stats");
    expect(html).toContain('data-testid="stats"');
    expect(html).toContain("All time (UTC)");
    expect(html).toContain("Annie");
    expect(html).not.toContain(USER.email);
    expect(html).not.toContain(USER.id);
  });

  it("reads period, mode and season from the query string", async () => {
    getSessionUser.mockResolvedValue(USER);
    getGlobalStats.mockResolvedValue({
      ...PAYLOAD,
      period: "season",
      season: "2026-11",
      mode: "ranked",
      periodLabel: "November 2026 (UTC)",
      totals: { ...PAYLOAD.totals, matches: 0, activePlayers: 0, games: 0, wins: 0, losses: 0 },
    });
    const html = await renderPage({ period: "season", season: "2026-11", mode: "ranked" });
    expect(getGlobalStats).toHaveBeenCalledWith(DB, {
      period: "season",
      season: "2026-11",
      mode: "ranked",
      startMs: Date.UTC(2026, 10, 1, 0, 0, 0),
      endMs: Date.UTC(2026, 11, 1, 0, 0, 0) - 1,
      currentSeason: "2026-12",
      rankedSeason: "2026-11",
    });
    expect(html).toContain("November 2026 (UTC)");
    expect(html).toContain("No matches yet");
  });

  it("uses the default filters when a repeated query param arrives as an array", async () => {
    getSessionUser.mockResolvedValue(USER);
    getGlobalStats.mockResolvedValue(PAYLOAD);
    await renderPage({ period: ["7d", "bad"] });
    expect(getGlobalStats).toHaveBeenCalledWith(
      DB,
      expect.objectContaining({ period: "all", mode: "all" }),
    );
  });

  it.each([
    [{ period: "year" }, "Period must be one of"],
    [{ season: "2026-13" }, "YYYY-MM"],
    [{ mode: "bogus" }, "Mode must be one of"],
  ])(
    "shows an accessible invalid-filter state without querying for %j",
    async (params, expected) => {
      getSessionUser.mockResolvedValue(USER);
      const html = await renderPage(params);
      expect(html).toContain('data-testid="stats-invalid-filters"');
      expect(html).toContain('role="alert"');
      expect(html).toContain(expected);
      expect(html).toContain('data-testid="stats-invalid-reset"');
      expect(html).toContain('href="/stats"');
      expect(getGlobalStats).not.toHaveBeenCalled();
      expect(getDb).not.toHaveBeenCalled();
    },
  );

  it("logs a sanitized event and lets the error boundary handle repository failures", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getSessionUser.mockResolvedValue(USER);
    getGlobalStats.mockRejectedValue(new Error("connection refused password=hunter2"));
    await expect(renderPage()).rejects.toThrow("connection refused");
    const logged = errorSpy.mock.calls.flat().map(String).join(" ");
    expect(logged).toContain("global_stats_query_failed");
    expect(logged).not.toContain("hunter2");
    expect(logged).not.toContain(USER.email);
    expect(logged).not.toContain(USER.id);
  });
});
