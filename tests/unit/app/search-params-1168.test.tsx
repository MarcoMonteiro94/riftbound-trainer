import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = { search: "" };
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  useSearchParams: () => new URLSearchParams(url.search),
}));

const requirePageUser = vi.fn();
vi.mock("@/lib/auth/guard", () => ({
  requirePageUser: (nextPath: string) => requirePageUser(nextPath),
}));

const getViewer = vi.fn();
vi.mock("@/lib/auth/profile", () => ({
  getViewer: () => getViewer(),
}));

vi.mock("@/app/stats/stats-screen", () => ({
  StatsScreen: ({
    filters,
  }: {
    filters: { period: string; mode: string; season: string | null };
  }) => (
    <div
      data-testid="stats-screen-probe"
      data-period={filters.period}
      data-mode={filters.mode}
      data-season={filters.season ?? ""}
    />
  ),
}));

const { firstSearchParam } = await import("@/lib/search-params");
const { parseYouFilters } = await import("@/app/you/you-data");
const { default: YouPage } = await import("@/app/you/page");
const { default: StatsPage } = await import("@/app/stats/page");
const { default: LeaderboardPage } = await import("@/app/leaderboard/page");

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "viewer@riftbound.gg",
  displayName: "Viewer",
  createdAt: "2026-01-01T00:00:00.000Z",
};

type SearchParams = Record<string, string | string[] | undefined>;

// /you lê o filtro da URL no cliente (#1311).
const renderYou = async (search: string) => {
  url.search = search;
  return renderToStaticMarkup(await YouPage());
};

const youFilters = (search: string) => parseYouFilters(new URLSearchParams(search), "2026-12");

const renderStats = async (params: SearchParams = {}) =>
  renderToStaticMarkup(await StatsPage({ searchParams: Promise.resolve(params) }));

// /leaderboard lê a temporada da URL no cliente (#1300).
const renderLeaderboard = async (search: string) => {
  url.search = search;
  return renderToStaticMarkup(await LeaderboardPage());
};

beforeEach(() => {
  requirePageUser.mockReset();
  requirePageUser.mockResolvedValue(USER);
  getViewer.mockReset();
  getViewer.mockResolvedValue({
    user: USER,
    profile: { displayName: "Viewer", premium: false },
    premium: false,
  });
  vi.spyOn(Date, "now").mockReturnValue(NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("firstSearchParam (#1168)", () => {
  it("normalizes string, repeated array, empty array and missing values", () => {
    expect(firstSearchParam("ranked")).toBe("ranked");
    expect(firstSearchParam(["ranked", "all"])).toBe("ranked");
    expect(firstSearchParam([])).toBeNull();
    expect(firstSearchParam(undefined)).toBeNull();
  });
});

describe("page searchParams normalization (#1168)", () => {
  it("/you uses the first repeated mode and season instead of falling back to defaults", async () => {
    const search = "?mode=ranked&mode=all&season=2026-11&season=all";
    expect(youFilters(search)).toMatchObject({
      ok: true,
      value: { mode: "ranked", season: "2026-11" },
    });
    expect(await renderYou(search)).not.toContain('data-testid="you-invalid-filters"');
  });

  it("/you validates the first repeated value, not a later one", async () => {
    expect(await renderYou("?mode=bogus&mode=ranked")).toContain(
      'data-testid="you-invalid-filters"',
    );
    expect(await renderYou("?mode=ranked&mode=bogus")).not.toContain(
      'data-testid="you-invalid-filters"',
    );
  });

  it("/stats uses the first repeated period, mode and season", async () => {
    const html = await renderStats({
      period: ["season", "all"],
      mode: ["ranked", "all"],
      season: ["2031-03", "2031-04"],
    });
    expect(html).toContain('data-testid="stats-screen-probe"');
    expect(html).toContain('data-period="season"');
    expect(html).toContain('data-mode="ranked"');
    expect(html).toContain('data-season="2031-03"');
    expect(html).not.toContain('data-testid="stats-invalid-filters"');
  });

  it("/stats rejects an invalid first repeated value instead of defaulting", async () => {
    const html = await renderStats({ period: ["year", "season"] });
    expect(html).toContain('data-testid="stats-invalid-filters"');
    expect(html).toContain("Period must be one of");
    expect(html).not.toContain('data-testid="stats-screen-probe"');
  });

  it("/leaderboard uses the first repeated season", async () => {
    const html = await renderLeaderboard("?season=2025-11&season=2026-13");
    expect(html).toContain("Ranked, November 2025");
    expect(html).toContain('data-testid="leaderboard-loading"');
    expect(html).not.toContain('data-testid="invalid-season"');
  });

  it("/leaderboard rejects an invalid first repeated season instead of using a later one", async () => {
    const html = await renderLeaderboard("?season=2026-13&season=2025-11");
    expect(html).toContain('data-testid="invalid-season"');
    expect(html).not.toContain('data-testid="leaderboard-loading"');
  });
});
