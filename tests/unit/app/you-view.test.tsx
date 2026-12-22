// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_YOU_FILTERS,
  type YouFilters,
  type UserMatchItem,
  type UserStats,
} from "@/app/you/you-data";
import { YouFilterInvalid, YouView } from "@/app/you/you-view";
import { YouMatchDetail } from "@/app/you/matches/[id]/you-match-detail";
import { MatchDetailPageSkeleton, YouPageSkeleton, YouBodySkeleton } from "@/app/you/you-skeleton";
import { DETAIL_FIXTURE, MATCH_FIXTURE, STATS_FIXTURE, jsonResponse } from "./you-fixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PROFILE = { displayName: "Player One", premium: false } as const;
const CURRENT_SEASON = "2026-12";

const render = async (element: React.ReactElement) => {
  await act(async () => {
    root.render(element);
  });
  await flush();
};

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const waitUntil = async (predicate: () => boolean, timeoutMs = 500) => {
  const started = Date.now();
  while (!predicate() && Date.now() - started < timeoutMs) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
};

const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const queryAll = (id: string) => [
  ...container.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`),
];

type FetchHandler = (url: string) => Response | Promise<Response>;

function stubFetch(handler: FetchHandler) {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    return Promise.resolve(handler(url));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const CASUAL_MATCH: UserMatchItem = {
  ...MATCH_FIXTURE,
  matchId: "10000000-0000-4000-8000-000000000002",
  mode: "casual",
  result: "loss",
  opponent: { displayName: "  " },
  reason: "concede",
  ratingDelta: null,
  finishedAt: "2026-12-19T09:30:00.000Z",
  startedAt: "2026-12-19T09:25:00.000Z",
  durationMs: 300000,
};

function statsHandler(stats: UserStats = STATS_FIXTURE): FetchHandler {
  return (url) => {
    if (url === "/api/me/stats") return jsonResponse(stats);
    return jsonResponse({ items: [], nextCursor: null });
  };
}

describe("YouView loaded state (#1101)", () => {
  it("renders profile, summary, mode breakdown, top decks and recent matches", async () => {
    const fetchMock = stubFetch((url) => {
      if (url === "/api/me/stats") {
        return jsonResponse({
          ...STATS_FIXTURE,
          email: "player@riftbound.test",
          accountId: "11111111-1111-4111-8111-111111111111",
        });
      }
      return jsonResponse({
        items: [
          {
            ...MATCH_FIXTURE,
            opponentEmail: "rival@riftbound.test",
            opponentDeckList: ["Incinerate", "Disintegrate"],
          },
          CASUAL_MATCH,
        ],
        nextCursor: null,
      });
    });
    await render(
      <YouView profile={PROFILE} filters={DEFAULT_YOU_FILTERS} currentSeason={CURRENT_SEASON} />,
    );

    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      "/api/me/stats",
      "/api/me/matches?mode=all&period=all&limit=20",
    ]);
    expect(container.querySelector("h1")?.textContent).toBe("You");
    expect(query("you-profile-name")?.textContent).toBe("Player One");
    expect(query("you-plan-badge")?.textContent).toContain("Free");
    expect(query("you-stats-link")?.getAttribute("href")).toBe("/stats");
    expect(query("you-leaderboard-link")?.getAttribute("href")).toBe("/leaderboard");
    expect([...container.querySelectorAll("h2")].map((heading) => heading.textContent)).toEqual([
      "Summary",
      "Top decks",
      "Recent matches",
    ]);

    // Summary cards keep the games denominator next to W-L and win rate.
    expect(query("you-stat-games")?.textContent).toContain("12");
    expect(query("you-stat-record")?.textContent).toContain("8–4");
    expect(query("you-stat-record")?.textContent).toContain("67% win rate");
    expect(query("you-stat-record")?.textContent).toContain("12 games");
    expect(query("you-stat-streak")?.textContent).toContain("2-win streak");
    expect(query("you-stat-ranked")?.textContent).toContain("1350");
    expect(query("you-stat-ranked")?.textContent).toContain("Rank #2");
    expect(query("you-stat-ranked")?.textContent).toContain("Peak 1380");
    expect(query("you-ranked-season")?.textContent).toBe("December 2026 (UTC)");
    expect(query("you-ranked-rank")?.getAttribute("data-tier")).toBe("iron");
    expect(query("you-ranked-tier")?.textContent).toBe("Iron");
    expect(
      query("you-ranked-progress")
        ?.querySelector('[role="progressbar"]')
        ?.getAttribute("aria-valuenow"),
    ).toBe("50");
    expect(container.textContent).not.toContain("Provisional");

    const modeTable = query("you-mode-table")!;
    expect(modeTable.tagName).toBe("TABLE");
    expect(modeTable.querySelector("caption")?.textContent).toContain("games played");
    expect([...modeTable.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual([
      "Mode",
      "Games",
      "W–L",
      "Win rate",
    ]);
    const modeRows = queryAll("you-mode-row");
    expect(modeRows.map((row) => row.getAttribute("data-mode"))).toEqual([
      "all",
      "casual",
      "ranked",
    ]);
    expect(modeRows[0]?.textContent).toContain("All modes");
    expect(modeRows[0]?.textContent).toContain("8–4");
    expect(modeRows[0]?.textContent).toContain("67%");
    expect(modeRows[1]?.textContent).toContain("2–2");
    expect(modeRows[1]?.textContent).toContain("50%");
    expect(modeRows[2]?.textContent).toContain("6–2");
    expect(modeRows[2]?.textContent).toContain("75%");
    expect(modeRows[1]?.querySelector('[aria-label="2 wins, 2 losses"]')).not.toBeNull();

    const deckRows = queryAll("you-top-deck-row");
    expect(deckRows).toHaveLength(2);
    expect(deckRows[0]?.textContent).toContain("Annie Burn");
    expect(deckRows[0]?.textContent).toContain("Annie - Dark Child");
    expect(deckRows[0]?.textContent).toContain("Annie - Fiery");
    expect(deckRows[0]?.textContent).toContain("Saved deck");
    expect(deckRows[0]?.textContent).toContain("8");
    expect(deckRows[0]?.textContent).toContain("6–2");
    expect(deckRows[0]?.textContent).toContain("75%");
    expect(deckRows[1]?.textContent).toContain("Starter deck");
    expect(deckRows[1]?.textContent).toContain("Low sample");
    const deckCards = queryAll("you-top-deck-card");
    expect(deckCards).toHaveLength(2);
    expect(deckCards[0]?.textContent).toContain("Annie Burn");
    expect(deckCards[1]?.textContent).toContain("Low sample");

    const matches = queryAll("you-match");
    expect(matches).toHaveLength(2);
    expect(matches[0]?.getAttribute("data-mode")).toBe("ranked");
    expect(matches[0]?.getAttribute("data-result")).toBe("win");
    expect(matches[0]?.querySelector('[data-testid="you-match-result"]')?.textContent).toContain(
      "Won",
    );
    expect(matches[0]?.querySelector('[data-testid="you-match-opponent"]')?.textContent).toBe(
      "vs Rival Two",
    );
    expect(matches[0]?.querySelector('[data-testid="you-match-mode"]')?.textContent).toBe("Ranked");
    expect(matches[0]?.querySelector('[data-testid="you-match-your-deck"]')?.textContent).toBe(
      "Annie Burn · Annie - Dark Child · Annie - Fiery",
    );
    expect(matches[0]?.querySelector('[data-testid="you-match-opponent-deck"]')?.textContent).toBe(
      "Garen - Commander · Garen - Might of Demacia",
    );
    expect(matches[0]?.querySelector('[data-testid="you-match-date"]')?.textContent).toBe(
      "2026-12-20 14:05 UTC",
    );
    expect(matches[0]?.querySelector('[data-testid="you-match-duration"]')?.textContent).toBe(
      "2m 05s",
    );
    expect(matches[0]?.querySelector('[data-testid="you-match-reason"]')?.textContent).toBe(
      "Victory",
    );
    expect(matches[0]?.querySelector('[data-testid="you-match-rating-delta"]')?.textContent).toBe(
      "+16",
    );
    const link = matches[0]?.querySelector<HTMLAnchorElement>('[data-testid="you-match-link"]');
    expect(link?.getAttribute("href")).toBe(`/you/matches/${MATCH_FIXTURE.matchId}`);
    expect(link?.getAttribute("aria-label")).toBe(
      "View match details against Rival Two, 2026-12-20 14:05 UTC",
    );

    expect(matches[1]?.getAttribute("data-mode")).toBe("casual");
    expect(matches[1]?.getAttribute("data-result")).toBe("loss");
    expect(matches[1]?.querySelector('[data-testid="you-match-result"]')?.textContent).toContain(
      "Lost",
    );
    expect(matches[1]?.querySelector('[data-testid="you-match-opponent"]')?.textContent).toBe(
      "vs Player",
    );
    expect(matches[1]?.querySelector('[data-testid="you-match-mode"]')?.textContent).toBe("Casual");
    expect(matches[1]?.querySelector('[data-testid="you-match-reason"]')?.textContent).toBe(
      "Concede",
    );
    expect(matches[1]?.querySelector('[data-testid="you-match-rating-delta"]')).toBeNull();
    expect(query("you-matches-end")?.textContent).toBe("No more matches.");

    const text = container.textContent ?? "";
    expect(text).not.toContain("player@riftbound.test");
    expect(text).not.toContain("rival@riftbound.test");
    expect(text).not.toContain("11111111-1111-4111-8111-111111111111");
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    expect(text).not.toContain("Incinerate");
  });

  it("serializes the initial /you reads and keeps loading until both finish (#1113)", async () => {
    const pending: { stats?: () => void; matches?: () => void } = {};
    const requested: string[] = [];
    stubFetch((url) => {
      requested.push(url);
      if (url === "/api/me/stats") {
        return new Promise<Response>((resolve) => {
          pending.stats = () => resolve(jsonResponse(STATS_FIXTURE));
        });
      }
      return new Promise<Response>((resolve) => {
        pending.matches = () => resolve(jsonResponse({ items: [MATCH_FIXTURE], nextCursor: null }));
      });
    });
    await act(async () => {
      root.render(
        <YouView profile={PROFILE} filters={DEFAULT_YOU_FILTERS} currentSeason={CURRENT_SEASON} />,
      );
    });
    await flush();
    expect(requested).toEqual(["/api/me/stats"]);
    expect(query("you-loading")).not.toBeNull();
    expect(query("you-summary")).toBeNull();

    await act(async () => {
      pending.stats?.();
    });
    await flush();
    expect(requested).toEqual(["/api/me/stats", "/api/me/matches?mode=all&period=all&limit=20"]);
    expect(query("you-loading")).not.toBeNull();
    expect(query("you-summary")).toBeNull();

    await act(async () => {
      pending.matches?.();
    });
    await flush();
    expect(query("you-loading")).toBeNull();
    expect(query("you-summary")).not.toBeNull();
    expect(queryAll("you-match")).toHaveLength(1);
  });

  it("loads /you when the APIs fail only if two reads run concurrently (#1113)", async () => {
    let active = 0;
    let maxActive = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      active += 1;
      maxActive = Math.max(maxActive, active);
      // Simula o pool max:1 do app serverless: duas leituras concorrentes
      // estouram o deadline e falham; uma leitura sozinha devolve 200.
      const overlapped = active > 1;
      try {
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (overlapped) return jsonResponse({ error: "internal_error" }, 500);
        if (url === "/api/me/stats") return jsonResponse(STATS_FIXTURE);
        return jsonResponse({ items: [MATCH_FIXTURE], nextCursor: null });
      } finally {
        active -= 1;
      }
    });
    vi.stubGlobal("fetch", fetchMock);
    await render(
      <YouView profile={PROFILE} filters={DEFAULT_YOU_FILTERS} currentSeason={CURRENT_SEASON} />,
    );
    await waitUntil(() => query("you-summary") !== null || query("you-error") !== null);
    expect(maxActive).toBe(1);
    expect(query("you-error")).toBeNull();
    expect(query("you-summary")).not.toBeNull();
    expect(queryAll("you-match")).toHaveLength(1);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      "/api/me/stats",
      "/api/me/matches?mode=all&period=all&limit=20",
    ]);
  });

  it("shows Premium badge and an Unrated CTA when the viewer has no ranked rating", async () => {
    stubFetch(
      statsHandler({
        ...STATS_FIXTURE,
        ranked: null,
        byMode: {
          casual: { games: 12, wins: 8, losses: 4 },
          ranked: { games: 0, wins: 0, losses: 0 },
        },
        topDecks: STATS_FIXTURE.topDecks,
      }),
    );
    await render(
      <YouView
        profile={{ displayName: "Premium Patron", premium: true }}
        filters={DEFAULT_YOU_FILTERS}
        currentSeason={CURRENT_SEASON}
      />,
    );
    expect(query("you-plan-badge")?.textContent).toContain("Premium");
    expect(query("you-stat-ranked")?.textContent).toContain("Unrated");
    const cta = query("you-unrated-cta") as HTMLAnchorElement;
    expect(cta.getAttribute("href")).toBe("/online?mode=ranked");
    expect(cta.textContent).toContain("Play Ranked");
  });

  it("does not show streak when there are no matches", async () => {
    const emptyStats: UserStats = {
      games: 0,
      wins: 0,
      losses: 0,
      winRate: null,
      streak: null,
      byMode: {
        casual: { games: 0, wins: 0, losses: 0 },
        ranked: { games: 0, wins: 0, losses: 0 },
      },
      ranked: null,
      topDecks: [],
    };
    stubFetch(statsHandler(emptyStats));
    await render(
      <YouView profile={PROFILE} filters={DEFAULT_YOU_FILTERS} currentSeason={CURRENT_SEASON} />,
    );
    expect(query("you-stat-streak")).toBeNull();
    expect(query("you-empty")).not.toBeNull();
  });

  it("renders filter links with aria-current and keeps the other filter in the href", async () => {
    const filters: YouFilters = { mode: "ranked", period: "30d" };
    const fetchMock = stubFetch((url) => {
      if (url === "/api/me/stats") return jsonResponse(STATS_FIXTURE);
      return jsonResponse({ items: [MATCH_FIXTURE], nextCursor: null });
    });
    await render(<YouView profile={PROFILE} filters={filters} currentSeason={CURRENT_SEASON} />);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/me/matches?mode=ranked&period=30d&limit=20");
    const nav = container.querySelector('nav[aria-label="Match filters"]')!;
    expect(nav.querySelectorAll('[role="group"]')).toHaveLength(2);
    const modeRanked = query("you-filter-mode-ranked")!;
    const period30d = query("you-filter-period-30d")!;
    expect(modeRanked.getAttribute("aria-current")).toBe("true");
    expect(period30d.getAttribute("aria-current")).toBe("true");
    expect(modeRanked.getAttribute("href")).toBe("/you?mode=ranked&period=30d");
    expect(query("you-filter-period-30d")?.textContent).toBe("Last 30 days (UTC)");
    expect(query("you-filter-period-season")?.textContent).toBe("December 2026 (UTC)");
    expect(query("you-filter-mode-casual")?.getAttribute("aria-current")).toBeNull();
    expect(query("you-filter-mode-casual")?.getAttribute("href")).toBe(
      "/you?mode=casual&period=30d",
    );
    expect(query("you-filter-period-all")?.getAttribute("href")).toBe("/you?mode=ranked");
    expect(query("you-filter-summary")?.textContent).toContain("Ranked · Last 30 days (UTC)");
    expect(queryAll("you-match")).toHaveLength(1);
  });

  it("shows the filtered empty state while keeping summary and top decks", async () => {
    stubFetch((url) => {
      if (url === "/api/me/stats") return jsonResponse(STATS_FIXTURE);
      return jsonResponse({ items: [], nextCursor: null });
    });
    await render(
      <YouView
        profile={PROFILE}
        filters={{ mode: "casual", period: "season" }}
        currentSeason={CURRENT_SEASON}
      />,
    );
    expect(query("you-matches-empty")?.textContent).toContain("No matches in this filter");
    const reset = query("you-matches-reset") as HTMLAnchorElement;
    expect(reset.getAttribute("href")).toBe("/you");
    expect(query("you-match-list")).toBeNull();
    expect(query("you-summary")).not.toBeNull();
    expect(query("you-top-decks-table")).not.toBeNull();
  });

  it("loads the next cursor page, appends matches and disables the button when done", async () => {
    const secondMatch: UserMatchItem = {
      ...CASUAL_MATCH,
      matchId: "10000000-0000-4000-8000-000000000003",
      opponent: { displayName: "Third Player" },
    };
    const fetchMock = stubFetch((url) => {
      if (url === "/api/me/stats") return jsonResponse(STATS_FIXTURE);
      if (url.includes("cursor=cursor-page-2")) {
        return jsonResponse({ items: [secondMatch], nextCursor: null });
      }
      return jsonResponse({ items: [MATCH_FIXTURE], nextCursor: "cursor-page-2" });
    });
    await render(
      <YouView profile={PROFILE} filters={DEFAULT_YOU_FILTERS} currentSeason={CURRENT_SEASON} />,
    );
    expect(queryAll("you-match")).toHaveLength(1);
    const button = query("you-load-more") as HTMLButtonElement;
    expect(button.textContent).toBe("Load more matches");
    expect(button.getAttribute("aria-busy")).toBe("false");
    await act(async () => {
      button.click();
    });
    await flush();
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      "/api/me/matches?mode=all&period=all&limit=20&cursor=cursor-page-2",
    );
    expect(queryAll("you-match")).toHaveLength(2);
    expect(queryAll("you-match")[1]?.textContent).toContain("vs Third Player");
    expect(query("you-load-more")).toBeNull();
    expect(query("you-matches-end")?.textContent).toBe("No more matches.");
  });

  it("keeps loaded matches and offers retry when loading more fails", async () => {
    let failPage = true;
    stubFetch((url) => {
      if (url === "/api/me/stats") return jsonResponse(STATS_FIXTURE);
      if (url.includes("cursor=cursor-page-2")) {
        return failPage
          ? jsonResponse({ error: "internal_error" }, 500)
          : jsonResponse({ items: [CASUAL_MATCH], nextCursor: null });
      }
      return jsonResponse({ items: [MATCH_FIXTURE], nextCursor: "cursor-page-2" });
    });
    await render(
      <YouView profile={PROFILE} filters={DEFAULT_YOU_FILTERS} currentSeason={CURRENT_SEASON} />,
    );
    const button = query("you-load-more") as HTMLButtonElement;
    await act(async () => {
      button.click();
    });
    await flush();
    expect(queryAll("you-match")).toHaveLength(1);
    expect(query("you-more-error")?.textContent).toContain("Couldn't load more matches.");
    expect((query("you-load-more") as HTMLButtonElement).textContent).toBe("Try again");
    failPage = false;
    await act(async () => {
      (query("you-load-more") as HTMLButtonElement).click();
    });
    await flush();
    expect(queryAll("you-match")).toHaveLength(2);
    expect(query("you-more-error")).toBeNull();
  });

  it("shows a retryable error state and recovers on retry", async () => {
    let failStats = true;
    const fetchMock = stubFetch((url) => {
      if (url === "/api/me/stats") {
        return failStats
          ? jsonResponse({ error: "internal_error" }, 500)
          : jsonResponse(STATS_FIXTURE);
      }
      return jsonResponse({ items: [MATCH_FIXTURE], nextCursor: null });
    });
    await render(
      <YouView profile={PROFILE} filters={DEFAULT_YOU_FILTERS} currentSeason={CURRENT_SEASON} />,
    );
    const error = query("you-error")!;
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toContain("Couldn't load your stats");
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1);
    expect(container.textContent).not.toContain("internal_error");
    // A falha nas stats encerra o carregamento inicial sem gastar outra leitura no pool.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    failStats = false;
    await act(async () => {
      (query("you-retry") as HTMLButtonElement).click();
    });
    await flush();
    expect(query("you-error")).toBeNull();
    expect(query("you-stat-games")?.textContent).toContain("12");
  });
});

describe("YouView empty, invalid and loading states (#1101)", () => {
  it("shows the first-match empty state with /play and /online CTAs and one primary button", async () => {
    const fetchMock = stubFetch((url) => {
      if (url === "/api/me/stats") {
        return jsonResponse({
          games: 0,
          wins: 0,
          losses: 0,
          winRate: null,
          streak: null,
          byMode: {
            casual: { games: 0, wins: 0, losses: 0 },
            ranked: { games: 0, wins: 0, losses: 0 },
          },
          ranked: null,
          topDecks: [],
        });
      }
      return jsonResponse({ items: [], nextCursor: null });
    });
    await render(
      <YouView profile={PROFILE} filters={DEFAULT_YOU_FILTERS} currentSeason={CURRENT_SEASON} />,
    );
    expect(fetchMock).toHaveBeenCalled();
    const empty = query("you-empty")!;
    expect(empty.querySelector("h2")?.textContent).toBe("Play your first match");
    const play = query("you-empty-play") as HTMLAnchorElement;
    expect(play.getAttribute("href")).toBe("/play");
    expect(play.textContent?.trim()).toBe("Play");
    const online = query("you-empty-online") as HTMLAnchorElement;
    expect(online.getAttribute("href")).toBe("/online");
    expect(online.textContent).toBe("Play online");
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1);
    expect(query("you-summary")).toBeNull();
    expect(query("you-match-list")).toBeNull();
  });

  it("renders the stable loading skeleton with aria-busy and status text", async () => {
    stubFetch(() => new Promise<Response>(() => {}));
    await act(async () => {
      root.render(
        <YouView profile={PROFILE} filters={DEFAULT_YOU_FILTERS} currentSeason={CURRENT_SEASON} />,
      );
    });
    const loading = query("you-loading")!;
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "Loading your stats…",
    );
    expect(container.querySelector("h1")?.textContent).toBe("You");
  });

  it("renders route skeletons with headings/status structure for /you and match detail", () => {
    const page = renderToStaticMarkup(<YouPageSkeleton />);
    expect(page).toContain('data-testid="you-page-loading"');
    expect(page).toContain('aria-busy="true"');
    expect(page).toContain("Loading your stats…");
    const detail = renderToStaticMarkup(<MatchDetailPageSkeleton />);
    expect(detail).toContain('data-testid="you-match-page-loading"');
    expect(detail).toContain("Loading match…");
    const body = renderToStaticMarkup(<YouBodySkeleton />);
    expect(body).toContain('data-testid="you-loading"');
  });

  it("renders the invalid filter state with a reset link", () => {
    const html = renderToStaticMarkup(
      <YouFilterInvalid message="Mode must be All, Casual or Ranked." profile={PROFILE} />,
    );
    expect(html).toContain('data-testid="you-invalid-filters"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("Mode must be All, Casual or Ranked.");
    expect(html).toContain('data-testid="you-invalid-reset"');
    expect(html).toContain('href="/you"');
  });
});

describe("YouMatchDetail states (#1101)", () => {
  it("renders the loading skeleton while the detail request is pending", async () => {
    stubFetch(() => new Promise<Response>(() => {}));
    await act(async () => {
      root.render(<YouMatchDetail matchId={MATCH_FIXTURE.matchId} />);
    });
    const loading = query("you-match-loading")!;
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Loading match…");
    expect(container.querySelector("h1")?.textContent).toBe("Match detail");
  });

  it("renders result, UTC timing, ratings before/after and deck summaries without PII", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({
        ...DETAIL_FIXTURE,
        email: "player@riftbound.test",
        accountId: "11111111-1111-4111-8111-111111111111",
        opponentDeckList: ["Incinerate"],
      }),
    );
    await render(<YouMatchDetail matchId={MATCH_FIXTURE.matchId} />);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/me/matches/${encodeURIComponent(MATCH_FIXTURE.matchId)}`,
    );
    expect(container.querySelector("h1")?.textContent).toBe("Match detail");
    const back = query("you-match-back") as HTMLAnchorElement;
    expect(back.getAttribute("href")).toBe("/you");
    expect(query("you-match-detail-result")?.textContent).toContain("Won");
    expect(query("you-match-result-panel")?.textContent).toContain("Won vs Rival Two");
    expect(query("you-match-detail-mode")?.textContent).toBe("Ranked");
    expect(query("you-match-detail-reason")?.textContent).toBe("Victory");
    expect(query("you-match-detail-duration")?.textContent).toBe("2m 05s");
    expect(query("you-match-detail-started")?.textContent).toBe("2026-12-20 14:03 UTC");
    expect(query("you-match-detail-finished")?.textContent).toBe("2026-12-20 14:05 UTC");
    expect(query("you-match-detail-season")?.textContent).toBe("2026-12");
    expect(query("you-match-detail-your-rating")?.textContent).toBe("1350 → 1366");
    expect(query("you-match-detail-your-delta")?.textContent).toBe("+16");
    expect(query("you-match-detail-opponent-rating")?.textContent).toBe("1500 → 1484");
    const yourDeck = query("you-match-detail-your-deck")!;
    expect(yourDeck.textContent).toContain("Annie Burn");
    expect(yourDeck.textContent).toContain("Annie - Dark Child");
    expect(yourDeck.textContent).toContain("Annie - Fiery");
    expect(yourDeck.textContent).toContain("Saved deck");
    const opponentDeck = query("you-match-detail-opponent-deck")!;
    expect(opponentDeck.textContent).toContain("Garen - Commander");
    expect(opponentDeck.textContent).toContain("Garen - Might of Demacia");
    expect(query("you-match-detail")?.textContent).toContain("Only deck summaries");
    const text = container.textContent ?? "";
    expect(text).not.toContain("player@riftbound.test");
    expect(text).not.toContain("11111111-1111-4111-8111-111111111111");
    expect(text).not.toContain("Incinerate");
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  });

  it("shows Deleted player when the opponent account no longer exists", async () => {
    stubFetch((url) =>
      url === "/api/me/stats"
        ? jsonResponse(STATS_FIXTURE)
        : jsonResponse({
            items: [{ ...CASUAL_MATCH, opponent: null }],
            nextCursor: null,
          }),
    );
    await render(
      <YouView profile={PROFILE} filters={DEFAULT_YOU_FILTERS} currentSeason={CURRENT_SEASON} />,
    );
    expect(query("you-match-opponent")?.textContent).toBe("vs Deleted player");
    expect(query("you-match-opponent")?.textContent).not.toContain("Player");
  });

  it("omits ratings for a casual match", async () => {
    stubFetch(() =>
      jsonResponse({
        ...CASUAL_MATCH,
        ratings: null,
      }),
    );
    await render(<YouMatchDetail matchId={CASUAL_MATCH.matchId} />);
    expect(query("you-match-ratings")).toBeNull();
    expect(query("you-match-detail-result")?.textContent).toContain("Lost");
    expect(query("you-match-detail-mode")?.textContent).toBe("Casual");
    expect(query("you-match-result-panel")?.textContent).toContain("Lost vs Player");
  });

  it("shows a not-found state for a 404 without leaking the id", async () => {
    stubFetch(() => jsonResponse({ error: "not_found" }, 404));
    await render(<YouMatchDetail matchId="foreign-other-account-match" />);
    const notFound = query("you-match-not-found")!;
    expect(notFound.textContent).toContain("Match not found");
    const back = query("you-match-not-found-back") as HTMLAnchorElement;
    expect(back.getAttribute("href")).toBe("/you");
    expect(container.textContent).not.toContain("foreign-other-account-match");
    expect(query("you-match-error")).toBeNull();
  });

  it("shows a retryable error state and recovers on retry", async () => {
    let fail = true;
    const fetchMock = stubFetch(() =>
      fail ? jsonResponse({ error: "internal_error" }, 500) : jsonResponse(DETAIL_FIXTURE),
    );
    await render(<YouMatchDetail matchId={MATCH_FIXTURE.matchId} />);
    const error = query("you-match-error")!;
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toContain("Couldn't load this match");
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fail = false;
    await act(async () => {
      (query("you-match-retry") as HTMLButtonElement).click();
    });
    await flush();
    expect(query("you-match-error")).toBeNull();
    expect(query("you-match-detail-result")?.textContent).toContain("Won");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
