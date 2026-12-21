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

const { default: LeaderboardPage, metadata } = await import("@/app/leaderboard/page");

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "viewer@riftbound.gg",
  displayName: "Viewer",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const renderPage = async (searchParams: Record<string, string | string[] | undefined> = {}) =>
  renderToStaticMarkup(await LeaderboardPage({ searchParams: Promise.resolve(searchParams) }));

beforeEach(() => {
  requirePageUser.mockReset();
  vi.spyOn(Date, "now").mockReturnValue(NOW);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("/leaderboard page (#1133)", () => {
  it("redirects guests to login with next=/leaderboard before reading filters", async () => {
    requirePageUser.mockImplementation(async (nextPath: string) => {
      throw new Error(`NEXT_REDIRECT:/login?next=${encodeURIComponent(nextPath)}`);
    });
    await expect(renderPage({ season: "2026-13" })).rejects.toThrow(
      "NEXT_REDIRECT:/login?next=%2Fleaderboard",
    );
    expect(requirePageUser).toHaveBeenCalledWith("/leaderboard");
  });

  it("shows the friendly Coming soon screen for non-beta accounts without fetching (#1209)", async () => {
    requirePageUser.mockResolvedValue({
      ...USER,
      createdAt: "2027-01-01T00:00:00.000Z",
    });
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const html = await renderPage({ season: "2026-13" });
    expect(html).toContain('data-testid="leaderboard-page"');
    expect(html).toContain('data-testid="beta-locked"');
    expect(html).toContain("Leaderboard is coming soon");
    expect(html).not.toContain('data-testid="leaderboard-loading"');
    expect(html).not.toContain('data-testid="invalid-season"');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps metadata and renders the client loading shell without reading data on the server", async () => {
    requirePageUser.mockResolvedValue(USER);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const html = await renderPage();
    expect(requirePageUser).toHaveBeenCalledWith("/leaderboard");
    expect(metadata.title).toBe("Leaderboard · Riftbound Trainer");
    expect(html).toContain('data-testid="leaderboard-page"');
    expect(html).toContain('data-testid="leaderboard-loading"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Loading leaderboard");
    expect(html).not.toContain(USER.email);
    expect(html).not.toContain(USER.id);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("accepts an explicit past season from the URL and ignores unknown params", async () => {
    requirePageUser.mockResolvedValue(USER);
    const html = await renderPage({
      season: "2025-11",
      accountId: "22222222-2222-4222-8222-222222222222",
    });
    expect(html).toContain('data-testid="leaderboard-loading"');
    expect(html).not.toContain('data-testid="invalid-season"');
    expect(html).not.toContain("22222222-2222-4222-8222-222222222222");
  });

  it("accepts a season in years 0001-0099 from the URL (#1115)", async () => {
    requirePageUser.mockResolvedValue(USER);
    const html = await renderPage({ season: "0099-12" });
    expect(html).toContain('data-testid="leaderboard-loading"');
    expect(html).not.toContain('data-testid="invalid-season"');
  });

  it("shows the invalid-season state without rendering the loader", async () => {
    requirePageUser.mockResolvedValue(USER);
    const html = await renderPage({ season: "2026-13" });
    expect(html).toContain('role="alert"');
    expect(html).toContain("YYYY-MM");
    expect(html).toContain('data-testid="invalid-season-current"');
    expect(html).not.toContain('data-testid="leaderboard-loading"');

    const zeroYear = await renderPage({ season: "0000-01" });
    expect(zeroYear).toContain('role="alert"');
    expect(zeroYear).toContain("YYYY-MM");
    expect(zeroYear).toContain('data-testid="invalid-season-current"');
    expect(zeroYear).not.toContain('data-testid="leaderboard-loading"');
  });
});
