import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

const getViewer = vi.fn();
vi.mock("@/lib/auth/profile", () => ({
  getViewer: () => getViewer(),
}));

const { default: YouPage } = await import("@/app/you/page");
const { default: YouMatchPage } = await import("@/app/you/matches/[id]/page");

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "player@riftbound.gg",
  displayName: "Player One",
  createdAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(() => {
  requirePageUser.mockReset();
  getViewer.mockReset();
});

const renderPage = async (
  searchParams: Record<string, string | string[] | undefined> = {},
): Promise<string> =>
  renderToStaticMarkup(await YouPage({ searchParams: Promise.resolve(searchParams) }));

describe("/you page (#1101)", () => {
  it("redirects guests to login with next=/you and renders no stats", async () => {
    requirePageUser.mockImplementation(async (nextPath: string) => {
      throw new Error(`NEXT_REDIRECT:/login?next=${encodeURIComponent(nextPath)}`);
    });
    await expect(renderPage()).rejects.toThrow("NEXT_REDIRECT:/login?next=%2Fyou");
    expect(requirePageUser).toHaveBeenCalledWith("/you");
    expect(getViewer).not.toHaveBeenCalled();
  });

  it("shows the friendly Coming soon screen for non-beta accounts without loading the viewer (#1209)", async () => {
    requirePageUser.mockResolvedValue({
      ...USER,
      createdAt: "2027-01-01T00:00:00.000Z",
    });
    const html = await renderPage({ mode: "ranked" });
    expect(html).toContain('data-testid="you-page"');
    expect(html).toContain('data-testid="beta-locked"');
    expect(html).toContain("Your stats are coming soon");
    expect(html).not.toContain('data-testid="you-loading"');
    expect(getViewer).not.toHaveBeenCalled();
  });

  it("renders the signed-in profile, plan badge and loading shell without leaking email", async () => {
    requirePageUser.mockResolvedValue(USER);
    getViewer.mockResolvedValue({
      user: USER,
      profile: { displayName: "Player One", premium: true },
      premium: true,
    });
    const html = await renderPage();
    expect(html).toContain("You");
    expect(html).toContain("Player One");
    expect(html).toContain("Premium");
    expect(html).toContain('data-testid="you-loading"');
    expect(html).not.toContain(USER.email);
    expect(html).not.toContain(USER.id);
  });

  it("falls back to the session display name or Player, never the email", async () => {
    requirePageUser.mockResolvedValue({ ...USER, displayName: null });
    getViewer.mockResolvedValue({
      user: { ...USER, displayName: null },
      profile: { displayName: "  ", premium: false },
      premium: false,
    });
    const html = await renderPage();
    expect(html).toContain("Player");
    expect(html).toContain("Free");
    expect(html).not.toContain(USER.email);
  });

  it("validates filters from the URL and shows the invalid filter state instead of fetching", async () => {
    requirePageUser.mockResolvedValue(USER);
    getViewer.mockResolvedValue({ user: USER, profile: null, premium: false });
    const badMode = await renderPage({ mode: "bogus" });
    expect(badMode).toContain('data-testid="you-invalid-filters"');
    expect(badMode).toContain("Mode must be All, Casual or Ranked.");
    expect(badMode).not.toContain('data-testid="you-loading"');
    const badPeriod = await renderPage({ period: "7d" });
    expect(badPeriod).toContain("Period must be Last 30 days, Current season or All time.");
    expect(badPeriod).toContain('data-testid="you-invalid-reset"');
  });

  it("accepts valid filters without leaking them through an accountId param", async () => {
    requirePageUser.mockResolvedValue(USER);
    getViewer.mockResolvedValue({
      user: USER,
      profile: { displayName: "Player One", premium: false },
      premium: false,
    });
    const html = await renderPage({
      mode: "ranked",
      period: "30d",
      accountId: "22222222-2222-4222-8222-222222222222",
    });
    expect(html).toContain('data-testid="you-loading"');
    expect(html).not.toContain("22222222-2222-4222-8222-222222222222");
  });
});

describe("/you/matches/[id] page (#1101)", () => {
  it("redirects guests with next including the match path", async () => {
    requirePageUser.mockImplementation(async (nextPath: string) => {
      throw new Error(`NEXT_REDIRECT:/login?next=${encodeURIComponent(nextPath)}`);
    });
    await expect(YouMatchPage({ params: Promise.resolve({ id: "match-123" }) })).rejects.toThrow(
      "NEXT_REDIRECT:/login?next=%2Fyou%2Fmatches%2Fmatch-123",
    );
    expect(requirePageUser).toHaveBeenCalledWith("/you/matches/match-123");
  });

  it("shows the friendly Coming soon screen on match detail for non-beta accounts (#1209)", async () => {
    requirePageUser.mockResolvedValue({
      ...USER,
      createdAt: "2027-01-01T00:00:00.000Z",
    });
    const html = renderToStaticMarkup(
      await YouMatchPage({ params: Promise.resolve({ id: "match-123" }) }),
    );
    expect(html).toContain('data-testid="you-match-page"');
    expect(html).toContain('data-testid="beta-locked"');
    expect(html).not.toContain('data-testid="you-match-detail"');
  });

  it("renders the match detail shell with loading state for a signed-in user", async () => {
    requirePageUser.mockResolvedValue(USER);
    const html = renderToStaticMarkup(
      await YouMatchPage({ params: Promise.resolve({ id: "match-123" }) }),
    );
    expect(requirePageUser).toHaveBeenCalledWith("/you/matches/match-123");
    expect(html).toContain('data-testid="you-match-page"');
    expect(html).toContain('data-testid="you-match-detail"');
    expect(html).toContain('data-state="loading"');
    expect(html).toContain("Loading match…");
    expect(html).toContain('data-testid="you-match-back"');
  });
});
