import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
const requirePageUser = vi.fn();
vi.mock("@/lib/auth/guard", () => ({
  requirePageUser: (nextPath: string) => requirePageUser(nextPath),
}));

const { default: StatsPage, metadata } = await import("@/app/stats/page");

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "viewer@riftbound.gg",
  displayName: "Viewer",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const renderPage = async (searchParams: Record<string, string | string[] | undefined> = {}) =>
  renderToStaticMarkup(await StatsPage({ searchParams: Promise.resolve(searchParams) }));

beforeEach(() => {
  requirePageUser.mockReset();
  vi.spyOn(Date, "now").mockReturnValue(NOW);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("/stats meta page (#1290)", () => {
  it("redirects guests to login with next=/stats before reading filters", async () => {
    requirePageUser.mockImplementation(async (nextPath: string) => {
      throw new Error(`NEXT_REDIRECT:/login?next=${encodeURIComponent(nextPath)}`);
    });
    await expect(renderPage({ period: "year" })).rejects.toThrow(
      "NEXT_REDIRECT:/login?next=%2Fstats",
    );
    expect(requirePageUser).toHaveBeenCalledWith("/stats");
  });

  it("shows the friendly Coming soon screen for non-beta accounts without fetching (#1209)", async () => {
    requirePageUser.mockResolvedValue({
      ...USER,
      createdAt: "2027-01-01T00:00:00.000Z",
    });
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const html = await renderPage({ period: "7d" });
    expect(html).toContain('data-testid="stats-page"');
    expect(html).toContain('data-testid="beta-locked"');
    expect(html).toContain("Global stats are coming soon");
    expect(html).toContain('data-testid="beta-locked-play"');
    expect(html).not.toContain('data-testid="stats-loading"');
    expect(html).not.toContain('data-testid="stats-invalid-filters"');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps metadata and renders the client loading shell without reading data on the server", async () => {
    requirePageUser.mockResolvedValue(USER);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const html = await renderPage();
    expect(requirePageUser).toHaveBeenCalledWith("/stats");
    expect(metadata.title).toBe("Meta stats · Riftbound Trainer");
    expect(html).toContain('data-testid="stats-page"');
    expect(html).toContain('data-testid="stats-loading"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Loading stats");
    expect(html).not.toContain("No matches yet");
    expect(html).not.toContain(USER.email);
    expect(html).not.toContain(USER.id);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("accepts valid URL filters and ignores unknown params like accountId", async () => {
    requirePageUser.mockResolvedValue(USER);
    const html = await renderPage({
      tab: "matchups",
      period: "season",
      mode: "casual",
      season: "2026-11",
      legend: "Annie",
      accountId: "22222222-2222-4222-8222-222222222222",
    });
    expect(html).toContain('data-testid="stats-loading"');
    expect(html).not.toContain('data-testid="stats-invalid-filters"');
    expect(html).not.toContain("22222222-2222-4222-8222-222222222222");
  });

  it("uses the first value when a repeated query param arrives as an array (#1168)", async () => {
    requirePageUser.mockResolvedValue(USER);
    const html = await renderPage({
      period: ["season", "year"],
      mode: ["ranked", "all"],
      season: ["2026-11", "2026-12"],
    });
    expect(html).toContain('data-testid="stats-loading"');
    expect(html).not.toContain('data-testid="stats-invalid-filters"');

    const invalidFirst = await renderPage({ period: ["year", "season"] });
    expect(invalidFirst).toContain('data-testid="stats-invalid-filters"');
    expect(invalidFirst).not.toContain('data-testid="stats-loading"');
  });

  it.each([
    [{ period: "year" }, "Period must be one of"],
    [{ season: "2026-13" }, "YYYY-MM"],
    [{ season: "0000-01" }, "YYYY-MM"],
    [{ mode: "bogus" }, "Mode must be one of"],
  ])(
    "shows an accessible invalid-filter state without rendering the loader for %j",
    async (params, expected) => {
      requirePageUser.mockResolvedValue(USER);
      const html = await renderPage(params);
      expect(html).toContain('data-testid="stats-invalid-filters"');
      expect(html).toContain('role="alert"');
      expect(html).toContain(expected);
      expect(html).toContain('data-testid="stats-invalid-reset"');
      expect(html).toContain('href="/stats"');
      expect(html).not.toContain('data-testid="stats-loading"');
    },
  );
});
