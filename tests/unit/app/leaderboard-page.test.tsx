import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
const getRankedLeaderboard = vi.fn();
vi.mock("@/lib/db/leaderboard", () => ({
  getRankedLeaderboard: (...args: unknown[]) => getRankedLeaderboard(...args),
}));

const { default: LeaderboardPage } = await import("@/app/leaderboard/page");

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "viewer@riftbound.gg",
  displayName: "Viewer",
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
      provisional: false,
    },
  ],
  me: null,
};

const renderPage = async (searchParams: Record<string, string | string[] | undefined> = {}) =>
  renderToStaticMarkup(await LeaderboardPage({ searchParams: Promise.resolve(searchParams) }));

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

describe("/leaderboard page (#1048)", () => {
  it("redirects guests to the login screen with next=/leaderboard", async () => {
    getSessionUser.mockResolvedValue(null);
    await expect(renderPage()).rejects.toThrow("NEXT_REDIRECT:/login?next=%2Fleaderboard");
    expect(getDb).not.toHaveBeenCalled();
    expect(getRankedLeaderboard).not.toHaveBeenCalled();
  });

  it("loads the current UTC season for the signed-in viewer and renders the page", async () => {
    getSessionUser.mockResolvedValue(USER);
    getRankedLeaderboard.mockResolvedValue(PAYLOAD);
    const html = await renderPage();
    expect(getRankedLeaderboard).toHaveBeenCalledWith(DB, {
      season: "2026-12",
      currentSeason: "2026-12",
      limit: 50,
      viewerAccountId: USER.id,
    });
    expect(html).toContain("Leaderboard");
    expect(html).toContain("December 2026");
    expect(html).toContain('data-testid="leaderboard-table"');
    expect(html).not.toContain(USER.email);
    expect(html).not.toContain(USER.id);
  });

  it("reads an explicit past season from the query string", async () => {
    getSessionUser.mockResolvedValue(USER);
    getRankedLeaderboard.mockResolvedValue({
      ...PAYLOAD,
      season: "2025-11",
      seasons: ["2026-12", "2025-11"],
    });
    const html = await renderPage({ season: "2025-11" });
    expect(getRankedLeaderboard).toHaveBeenCalledWith(DB, {
      season: "2025-11",
      currentSeason: "2026-12",
      limit: 50,
      viewerAccountId: USER.id,
    });
    expect(html).toContain('data-testid="current-season-link"');
    expect(html).toContain("November 2025");
  });

  it("shows the invalid-season state without querying the database", async () => {
    getSessionUser.mockResolvedValue(USER);
    const html = await renderPage({ season: "2026-13" });
    expect(html).toContain('role="alert"');
    expect(html).toContain("YYYY-MM");
    expect(html).toContain('data-testid="invalid-season-current"');
    expect(getRankedLeaderboard).not.toHaveBeenCalled();
    expect(getDb).not.toHaveBeenCalled();
  });

  it("logs a sanitized event and lets the error boundary handle repository failures", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getSessionUser.mockResolvedValue(USER);
    getRankedLeaderboard.mockRejectedValue(new Error("connection refused password=hunter2"));
    await expect(renderPage()).rejects.toThrow("connection refused");
    const logged = errorSpy.mock.calls.flat().map(String).join(" ");
    expect(logged).toContain("leaderboard_query_failed");
    expect(logged).not.toContain("hunter2");
    expect(logged).not.toContain(USER.email);
    expect(logged).not.toContain(USER.id);
  });
});
