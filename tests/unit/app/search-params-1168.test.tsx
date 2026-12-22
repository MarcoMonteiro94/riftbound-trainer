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

vi.mock("@/app/you/you-view", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/app/you/you-view")>();
  return {
    ...actual,
    YouView: ({ filters }: { filters: { mode: string; period: string } }) => (
      <div data-testid="you-view-probe" data-mode={filters.mode} data-period={filters.period} />
    ),
  };
});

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

const renderYou = async (params: SearchParams = {}) =>
  renderToStaticMarkup(await YouPage({ searchParams: Promise.resolve(params) }));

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
  it("/you uses the first repeated mode and period instead of falling back to defaults", async () => {
    const html = await renderYou({ mode: ["ranked", "all"], period: ["30d", "all"] });
    expect(html).toContain('data-testid="you-view-probe"');
    expect(html).toContain('data-mode="ranked"');
    expect(html).toContain('data-period="30d"');
    expect(html).not.toContain('data-testid="you-invalid-filters"');
  });

  it("/you validates the first repeated value, not a later one", async () => {
    const firstInvalid = await renderYou({ mode: ["bogus", "ranked"] });
    expect(firstInvalid).toContain('data-testid="you-invalid-filters"');
    expect(firstInvalid).not.toContain('data-testid="you-view-probe"');

    const secondInvalid = await renderYou({ mode: ["ranked", "bogus"], period: ["season", "7d"] });
    expect(secondInvalid).toContain('data-testid="you-view-probe"');
    expect(secondInvalid).toContain('data-mode="ranked"');
    expect(secondInvalid).toContain('data-period="season"');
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
