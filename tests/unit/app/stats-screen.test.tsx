// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GlobalStatsPayload } from "@/lib/stats/global";
import { StatsScreen } from "@/app/stats/stats-screen";
import { STATS_PAYLOAD } from "./stats-payloads";
import { jsonResponse } from "./you-fixtures";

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

const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const queryAll = (id: string) => [
  ...container.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`),
];

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function stubFetch(handler: FetchHandler) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    return Promise.resolve(handler(url, init));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const FILTERS = { period: "season", mode: "all", season: "2031-03" } as const;

function emptyPayload(overrides: Partial<GlobalStatsPayload> = {}): GlobalStatsPayload {
  return {
    ...STATS_PAYLOAD,
    mode: "casual",
    period: "7d",
    season: null,
    periodLabel: "Last 7 days (UTC)",
    totals: {
      matches: 0,
      activePlayers: 0,
      games: 0,
      wins: 0,
      losses: 0,
      winRate: null,
      lowSample: true,
      notice: "Not enough games yet",
    },
    byMode: {
      casual: { matches: 0, activePlayers: 0 },
      ranked: { matches: 0, activePlayers: 0 },
    },
    legends: [],
    champions: [],
    deckPairs: [],
    topDecks: [],
    rankedDistribution: null,
    ...overrides,
  };
}

describe("StatsScreen client loading (#1133)", () => {
  it("loads from the authenticated API, renders the view and drops unknown fields", async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({
        ...STATS_PAYLOAD,
        email: "player@riftbound.test",
        accountId: "11111111-1111-4111-8111-111111111111",
        topDecks: [
          {
            ...STATS_PAYLOAD.topDecks[0],
            deckId: "22222222-2222-4222-8222-222222222222",
            deckList: ["Incinerate"],
          },
        ],
      }),
    );
    await render(<StatsScreen filters={FILTERS} />);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/stats/global?period=season&mode=all&season=2031-03",
    );
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: expect.anything(),
      }),
    );
    expect(query("stats")?.getAttribute("data-state")).not.toBe("loading");
    expect(query("stats-loading")).toBeNull();
    expect(container.querySelector("h1")?.textContent).toBe("Global stats");
    expect(query("stats-card-matches")?.textContent).toContain("25");
    expect(query("stats-card-players")?.textContent).toContain("30");
    expect(query("stats-card-games")?.textContent).toContain("25–25");
    expect((query("period-select") as HTMLSelectElement).value).toBe("season");
    expect((query("mode-select") as HTMLSelectElement).value).toBe("all");
    expect((query("season-select") as HTMLSelectElement).value).toBe("2031-03");
    expect(queryAll("stats-legends-row")).toHaveLength(1);
    expect(query("stats-legends")).not.toBeNull();
    expect(query("stats-ranked-distribution")).not.toBeNull();
    const text = container.textContent ?? "";
    expect(text).not.toContain("player@riftbound.test");
    expect(text).not.toContain("11111111-1111-4111-8111");
    expect(text).not.toContain("22222222-2222-4222-8222");
    expect(text).not.toContain("Incinerate");
  });

  it("renders the accessible loading skeleton with the header while fetching", async () => {
    stubFetch(() => new Promise<Response>(() => {}));
    await act(async () => {
      root.render(<StatsScreen filters={FILTERS} />);
    });
    expect(query("stats")?.getAttribute("data-state")).toBe("loading");
    expect(container.querySelector("h1")?.textContent).toBe("Global stats");
    const loading = query("stats-loading")!;
    expect(loading.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "Loading global stats",
    );
    expect(queryAll("stats-skeleton-row")).toHaveLength(6);
  });

  it("shows the empty state when the API has no matches", async () => {
    stubFetch(() => jsonResponse(emptyPayload()));
    await render(<StatsScreen filters={{ period: "7d", mode: "casual", season: null }} />);
    expect(query("stats-empty")?.querySelector("h2")?.textContent).toBe("No matches yet");
    expect(query("stats-empty-cta")?.getAttribute("href")).toBe("/play");
    expect(query("stats-summary")).toBeNull();
  });

  it("shows a retryable role=alert error and recovers on retry", async () => {
    let fail = true;
    const fetchMock = stubFetch(() =>
      fail ? jsonResponse({ error: "internal_error" }, 500) : jsonResponse(STATS_PAYLOAD),
    );
    await render(<StatsScreen filters={FILTERS} />);
    const error = query("stats-error")!;
    expect(error.getAttribute("role")).toBe("alert");
    expect(error.textContent).toContain("Couldn't load global stats");
    expect(error.textContent).toContain("Try again in a moment.");
    expect(container.textContent).not.toContain("internal_error");
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1);
    expect(query("stats-retry")?.textContent).toBe("Try again");
    expect(container.querySelector('a[href="/"]')).not.toBeNull();

    fail = false;
    await act(async () => {
      (query("stats-retry") as HTMLButtonElement).click();
    });
    await flush();
    expect(query("stats-error")).toBeNull();
    expect(query("stats-card-matches")?.textContent).toContain("25");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("treats a malformed API payload as an error instead of rendering partial data", async () => {
    stubFetch(() =>
      jsonResponse({
        ...STATS_PAYLOAD,
        totals: { ...STATS_PAYLOAD.totals, winRate: 2 },
      }),
    );
    await render(<StatsScreen filters={FILTERS} />);
    expect(query("stats-error")?.getAttribute("role")).toBe("alert");
    expect(query("stats-card-matches")).toBeNull();
  });

  it("refetches with the new URL filters when the server passes different filters", async () => {
    const fetchMock = stubFetch((url) =>
      url.includes("period=all")
        ? jsonResponse({
            ...STATS_PAYLOAD,
            period: "all",
            season: null,
            mode: "ranked",
            periodLabel: "All time (UTC)",
          })
        : jsonResponse(STATS_PAYLOAD),
    );
    await render(<StatsScreen filters={FILTERS} />);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/stats/global?period=season&mode=all&season=2031-03",
    );

    await render(<StatsScreen filters={{ period: "all", mode: "ranked", season: null }} />);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/stats/global?period=all&mode=ranked");
    expect((query("period-select") as HTMLSelectElement).value).toBe("all");
    expect((query("mode-select") as HTMLSelectElement).value).toBe("ranked");
    expect((query("season-select") as HTMLSelectElement).value).toBe("2031-03");
  });
});
