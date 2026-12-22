// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StatsScreen } from "@/app/stats/stats-screen";
import {
  DEFAULT_META_FILTERS,
  filtersHref,
  legendApiUrl,
  overviewCacheKey,
  detailCacheKey,
  type MetaStatsFilters,
} from "@/app/stats/stats-data";
import type { MetaOverview } from "@/lib/stats/meta-contract";
import { formatPercent } from "@/lib/stats/meta-math";
import { jsonResponse } from "./you-fixtures";
import {
  makeDefaultMetaFixture,
  makeEmptyMetaFixture,
  makeFewMatchesFixture,
  makeLongNameFixture,
  makeOldMatchesFixture,
  makeOneLegendFixture,
  type MetaFixture,
} from "@tests/support/meta-fixtures";

vi.mock("@/components/cards", () => ({
  CardImage: ({ src }: { readonly src?: string | null }) => (
    <span data-testid="card-art" data-src={src ?? ""} />
  ),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  window.localStorage.clear();
  window.history.replaceState(null, "", "/stats");
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  window.scrollTo = vi.fn();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

const query = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const queryAll = (id: string) => [
  ...container.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`),
];

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const waitUntil = async (predicate: () => boolean, timeoutMs = 1500) => {
  const started = Date.now();
  while (!predicate() && Date.now() - started < timeoutMs) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  }
  expect(predicate()).toBe(true);
};

type ApiHandler = (url: URL, init?: RequestInit) => Response | Promise<Response>;

function stubApi(handler: ApiHandler) {
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input.toString(), "http://localhost");
    return Promise.resolve(handler(url, init));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function apiForFixture(
  fixture: MetaFixture,
  options: {
    readonly failOverview?: number;
    readonly failDetail?: number;
    readonly unauthorizedOverview?: boolean;
    readonly unauthorizedDetail?: boolean;
  } = {},
) {
  let overviewFails = options.failOverview ?? 0;
  let detailFails = options.failDetail ?? 0;
  return stubApi((url) => {
    if (url.pathname === "/api/stats/meta") {
      if (options.unauthorizedOverview) return jsonResponse({ error: "unauthorized" }, 401);
      if (overviewFails > 0) {
        overviewFails -= 1;
        return jsonResponse({ error: "internal_error" }, 500);
      }
      const mode = url.searchParams.get("mode") ?? "ranked";
      const period = url.searchParams.get("period") ?? "season";
      const season = url.searchParams.get("season");
      const data: MetaOverview = {
        ...fixture.overview,
        mode: mode as MetaOverview["mode"],
        period: period as MetaOverview["period"],
        season: period === "season" ? (season ?? fixture.overview.season) : null,
      };
      return jsonResponse(data);
    }
    if (url.pathname === "/api/stats/meta/legend") {
      if (options.unauthorizedDetail) return jsonResponse({ error: "unauthorized" }, 401);
      if (detailFails > 0) {
        detailFails -= 1;
        return jsonResponse({ error: "internal_error" }, 500);
      }
      const legend = url.searchParams.get("legend") ?? "";
      const detail = fixture.details[legend];
      if (detail === undefined) return jsonResponse({ error: "unknown_legend" }, 404);
      return jsonResponse(detail);
    }
    return jsonResponse({ error: "not_found" }, 404);
  });
}

async function renderScreen(filters: MetaStatsFilters = DEFAULT_META_FILTERS) {
  window.history.replaceState(null, "", filtersHref(filters));
  await act(async () => {
    root.render(<StatsScreen filters={filters} />);
  });
  await flush();
}

function legendRow(legend: string): HTMLElement | null {
  const table = query("stats-tier-table");
  if (table === null) return null;
  return (
    [...table.querySelectorAll<HTMLElement>('[data-testid="stats-tier-row"]')].find(
      (row) => row.dataset.legend === legend,
    ) ?? null
  );
}

describe("Meta stats screen: default, tabs, URL and numbers (#1290)", () => {
  it("loads the overview, renders the tier table and drops removed sections", async () => {
    const fixture = makeDefaultMetaFixture();
    const fetchMock = apiForFixture(fixture);
    await renderScreen();
    await waitUntil(() => query("stats-tier-table") !== null);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/stats/meta?period=season&mode=ranked");
    expect(container.querySelector("h1")?.textContent).toBe("Meta stats");
    expect(query("stats-sample")?.textContent).toContain(
      fixture.overview.matches.toLocaleString("en-US"),
    );
    expect(query("stats-sample-meta")?.textContent).toContain("Ranked · This season · Updated");
    const headers = [...query("stats-tier-table")!.querySelectorAll("thead th")];
    expect(headers.map((header) => header.textContent?.trim())).toEqual(
      expect.arrayContaining(["#", "Legend", "Games", "W–L", "Players", "Win rate"]),
    );
    expect(headers.every((header) => header.getAttribute("scope") === "col")).toBe(true);
    expect(headers[2]!.getAttribute("aria-sort")).toBe("descending");
    expect(headers[5]!.getAttribute("aria-sort")).toBe("none");
    expect(container.textContent).not.toContain("Champions");
    expect(container.textContent).not.toContain("rating distribution");
    expect(container.textContent).toContain("Tick = 50%. Band = margin of error (95%).");

    await act(async () => {
      query("stats-sort-wr")!.click();
    });
    expect(query("stats-sort-wr")!.getAttribute("data-on")).toBe("true");
    expect(query("stats-sort-wr")!.closest("th")!.getAttribute("aria-sort")).toBe("descending");
  });

  it("keeps numbers consistent across Tier list, By Legend and Matchups", async () => {
    const fixture = makeDefaultMetaFixture();
    const fetchMock = apiForFixture(fixture);
    const annie = fixture.overview.legends.find((row) => row.legend === "Annie - Dark Child")!;
    const garen = fixture.overview.legends.find(
      (row) => row.legend === "Garen - Might of Demacia",
    )!;
    const annieVsGaren = fixture.overview.cells.find(
      (cell) => cell.legend === annie.legend && cell.opponent === garen.legend,
    )!;
    await renderScreen();
    await waitUntil(() => query("stats-tier-table") !== null);
    const row = legendRow("Annie - Dark Child")!;
    expect(row.textContent).toContain(annie.games.toLocaleString("en-US"));
    expect(row.textContent).toContain(formatPercent(annie.wins / annie.games));

    await act(async () => {
      row.querySelector<HTMLButtonElement>('[data-testid="stats-tier-legend"]')!.click();
    });
    await waitUntil(() => query("stats-legend-view") !== null);
    await waitUntil(() => query("stats-cards-section") !== null);
    expect(window.location.search).toContain("tab=legend");
    expect(window.location.search).toContain("legend=Annie");
    expect(fetchMock.mock.calls[1]?.[0]).toBe(legendApiUrl(DEFAULT_META_FILTERS, annie.legend));
    expect(query("stats-legend-view")!.textContent).toContain("Annie");
    expect(query("stats-legend-view")!.textContent).toContain(annie.games.toLocaleString("en-US"));
    expect(query("stats-legend-view")!.textContent).toContain(
      formatPercent(annie.wins / annie.games),
    );
    const card = queryAll("stats-matchup-card").find(
      (element) => element.dataset.legend === garen.legend,
    )!;
    expect(card.getAttribute("aria-label")).toContain(garen.legend);
    expect(card.textContent).toContain(annieVsGaren.games.toLocaleString("en-US"));
    expect(card.textContent).toContain(formatPercent(annieVsGaren.wins / annieVsGaren.games, 0));

    await act(async () => {
      query("stats-tab-matchups")!.click();
    });
    await waitUntil(() => query("stats-matchup-grid") !== null);
    expect(window.location.search).toContain("tab=matchups");
    expect(query("stats-matchup-grid")!.querySelector("caption")?.textContent).toContain(
      "Win rate of the row Legend",
    );
    const rowButtons = queryAll("stats-matrix-row-button");
    expect(rowButtons.length).toBeGreaterThan(1);
    expect(rowButtons.every((button) => button.getAttribute("aria-label")?.includes(" - "))).toBe(
      true,
    );
    const annieVsGarenCell = query("stats-matchup-grid")!.querySelector<HTMLElement>(
      `td[data-legend="${garen.legend}"]`,
    );
    expect(annieVsGarenCell).not.toBeNull();
    expect(annieVsGarenCell!.textContent).toContain(annieVsGaren.games.toLocaleString("en-US"));
    expect(annieVsGarenCell!.textContent).toContain(
      formatPercent(annieVsGaren.wins / annieVsGaren.games, 0),
    );
  });

  it("updates the URL on tab and filter changes and restores on popstate", async () => {
    const fixture = makeDefaultMetaFixture();
    const fetchMock = apiForFixture(fixture);
    await renderScreen();
    await waitUntil(() => query("stats-tier-table") !== null);

    await act(async () => {
      query("stats-tab-matchups")!.click();
    });
    expect(new URL(window.location.href).searchParams.get("tab")).toBe("matchups");
    await waitUntil(() => query("stats-matchup-grid") !== null);

    await act(async () => {
      query("stats-mode-casual")!.click();
    });
    expect(new URL(window.location.href).searchParams.get("mode")).toBe("casual");
    await waitUntil(
      () =>
        fetchMock.mock.calls.some((call) => String(call[0]).includes("mode=casual")) &&
        query("stats-view")?.getAttribute("data-stale") === null,
    );

    await act(async () => {
      const select = query("stats-period-select") as HTMLSelectElement;
      select.value = "7d";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(new URL(window.location.href).searchParams.get("period")).toBe("7d");
    await waitUntil(() =>
      fetchMock.mock.calls.some((call) => String(call[0]).includes("period=7d")),
    );

    window.history.replaceState(null, "", "/stats?tab=legend&mode=casual&period=all");
    await act(async () => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitUntil(() =>
      fetchMock.mock.calls.some((call) => String(call[0]).includes("period=all&mode=casual")),
    );
    expect(query("stats-tab-legend")!.getAttribute("aria-selected")).toBe("true");
    await waitUntil(() => query("stats-legend-view") !== null);
  });

  it("fades the previous numbers while a filter loads without unmounting the view", async () => {
    const base = makeDefaultMetaFixture();
    const changed = makeDefaultMetaFixture({ mode: "casual", seed: 99, volume: 8000 });
    let release: (() => void) | null = null;
    let held = false;
    stubApi((url) => {
      if (url.pathname === "/api/stats/meta" && held) {
        return new Promise<Response>((resolve) => {
          release = () => resolve(jsonResponse({ ...changed.overview, mode: "casual" }));
        });
      }
      return jsonResponse(base.overview);
    });
    await renderScreen();
    await waitUntil(() => query("stats-tier-table") !== null);
    const view = query("stats-view")!;
    const before = view.innerHTML;

    held = true;
    await act(async () => {
      query("stats-mode-casual")!.click();
    });
    await waitUntil(() => release !== null);
    expect(query("stats-view")).toBe(view);
    expect(query("stats-view")!.getAttribute("data-stale")).toBe("true");
    expect(query("stats-view")!.getAttribute("aria-busy")).toBe("true");
    expect(query("stats-view")!.textContent).toContain("Updating");
    expect(query("stats-sample")!.textContent).toContain(
      base.overview.matches.toLocaleString("en-US"),
    );
    expect(query("stats-view")!.innerHTML).toContain(before.slice(0, 30));

    await act(async () => {
      release?.();
    });
    await waitUntil(() => query("stats-view")!.getAttribute("data-stale") === null);
    expect(query("stats-sample")!.textContent).toContain(
      changed.overview.matches.toLocaleString("en-US"),
    );
  });

  it("search filters Legends and the empty search offers Clear search", async () => {
    const fixture = makeDefaultMetaFixture();
    apiForFixture(fixture);
    await renderScreen();
    await waitUntil(() => query("stats-tier-table") !== null);
    const search = query("stats-search") as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(search, "Katarina");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(query("stats-search-empty")?.textContent).toContain("No Legend matches");
    expect(query("stats-search-empty")?.textContent).toContain("Check the spelling");
    await act(async () => {
      query("stats-clear-search")!.click();
    });
    expect(query("stats-search-empty")).toBeNull();
    expect(query("stats-tier-table")).not.toBeNull();
  });
});

describe("Meta stats screen: states (#1290)", () => {
  it("shows the zero-match state with Play online and See all time and modes", async () => {
    const fetchMock = apiForFixture(makeEmptyMetaFixture());
    await renderScreen();
    await waitUntil(() => query("stats-empty") !== null);
    expect(query("stats-empty")!.textContent).toContain("No Ranked matches in this period");
    expect(query("stats-empty-cta")!.getAttribute("href")).toBe("/online");
    expect(query("stats-empty-wide")?.textContent).toBe("See all time and modes");
    await act(async () => {
      query("stats-empty-wide")!.click();
    });
    await waitUntil(() =>
      fetchMock.mock.calls.some((call) => String(call[0]).includes("period=all&mode=all")),
    );
    expect(new URL(window.location.href).searchParams.get("mode")).toBe("all");
    expect(new URL(window.location.href).searchParams.get("period")).toBe("all");
  });

  it("shows the few-matches state with counts and no win rate", async () => {
    const fixture = makeFewMatchesFixture();
    apiForFixture(fixture);
    await renderScreen();
    await waitUntil(() => query("stats-tier-table") !== null);
    expect(container.textContent).toContain("Not enough games yet");
    const rates = queryAll("stats-tier-rate").map((element) => element.textContent ?? "");
    expect(rates.length).toBeGreaterThan(0);
    expect(
      rates.every((text) => text.includes("of 20 games") || text.includes("mirror matches")),
    ).toBe(true);
    expect(rates.join(" ")).not.toContain("%");
    await act(async () => {
      query("stats-tab-legend")!.click();
    });
    await waitUntil(() => query("stats-card-item") === null && query("stats-few-message") !== null);
    expect(container.textContent).toContain("games to show a win rate");
    expect(container.textContent).toContain("show up after that");
  });

  it("shows the one-legend state and the too-few matchups grid", async () => {
    apiForFixture(makeOneLegendFixture());
    await renderScreen();
    await waitUntil(() => query("stats-tier-table") !== null);
    expect(query("stats-tier-table")!.textContent).toContain("31 mirror matches");
    await act(async () => {
      query("stats-tab-matchups")!.click();
    });
    await waitUntil(() => query("stats-matchups-too-few") !== null);
    expect(query("stats-matchups-too-few")!.textContent).toContain("Not enough Legends to compare");
    expect(query("stats-matchups-too-few")!.textContent).toContain("See all time");
  });

  it("shows Not tracked yet only in the missing parts of old matches", async () => {
    const fixture = makeOldMatchesFixture();
    apiForFixture(fixture);
    const legend = fixture.overview.legends[0]!;
    expect(legend.games).toBeGreaterThanOrEqual(20);
    await renderScreen({ ...DEFAULT_META_FILTERS, tab: "legend", legend: legend.legend });
    await waitUntil(() => query("stats-legend-view") !== null);
    await waitUntil(() => query("stats-cards-section") !== null);
    const view = query("stats-legend-view")!;
    expect(view.textContent).toContain("not tracked yet");
    expect(view.textContent).toContain(formatPercent(legend.wins / legend.games));
    const notTracked = queryAll("stats-not-tracked");
    expect(notTracked.length).toBeGreaterThanOrEqual(3);
    expect(notTracked[0]!.textContent).toContain("Not tracked yet");
    expect(
      queryAll("stats-matchup-card").some((card) => card.textContent?.includes("Not tracked yet")),
    ).toBe(true);
  });

  it("shows mirror cells and the mirror card", async () => {
    const fixture = makeDefaultMetaFixture();
    apiForFixture(fixture);
    await renderScreen({ ...DEFAULT_META_FILTERS, tab: "matchups" });
    await waitUntil(() => query("stats-matchup-grid") !== null);
    const grid = query("stats-matchup-grid")!;
    expect(grid.textContent).toContain("Mirror");
    expect(grid.textContent).toContain("1st");
    const garenButton = queryAll("stats-matrix-row-button").find(
      (button) => button.getAttribute("aria-label") === "Garen - Might of Demacia",
    )!;
    await act(async () => {
      garenButton.click();
    });
    await waitUntil(() => query("stats-mirror-card") !== null);
    expect(query("stats-mirror-card")!.textContent).toContain("Mirror");
    expect(query("stats-mirror-card")!.textContent).toContain("24");
  });

  it("renders long Legend names in full", async () => {
    apiForFixture(makeLongNameFixture());
    await renderScreen();
    await waitUntil(() => query("stats-tier-table") !== null);
    expect(query("stats-tier-table")!.textContent).toContain("Seraphine");
    expect(query("stats-tier-table")!.textContent).toContain("Starry-Eyed Songstress");
    await act(async () => {
      query("stats-tab-legend")!.click();
    });
    await waitUntil(() => query("stats-legend-view") !== null);
    expect(query("stats-legend-select")!.textContent).toContain(
      "Seraphine · Starry-Eyed Songstress",
    );
    expect(query("stats-legend-view")!.querySelector("h2")?.textContent).toBe("Seraphine");
    expect(query("stats-legend-view")!.textContent).toContain("Starry-Eyed Songstress");
  });

  it("shows the invalid-legend banner and falls back to the most played Legend", async () => {
    const fixture = makeDefaultMetaFixture();
    const fetchMock = apiForFixture(fixture);
    await renderScreen({
      ...DEFAULT_META_FILTERS,
      tab: "legend",
      legend: "Nobody - Unknown",
    });
    await waitUntil(() => query("stats-bad-legend") !== null);
    expect(query("stats-bad-legend")!.getAttribute("role")).toBe("alert");
    expect(query("stats-bad-legend")!.textContent).toContain("Showing the most played one instead");
    await waitUntil(() => query("stats-legend-view") !== null);
    const requested = fetchMock.mock.calls
      .map((call) => String(call[0]))
      .find((url) => url.includes("/api/stats/meta/legend"));
    expect(new URL(requested!, "http://localhost").searchParams.get("legend")).toBe(
      "Annie - Dark Child",
    );
  });

  it("shows the partial error inline and retries only the failed section", async () => {
    const fixture = makeDefaultMetaFixture();
    const fetchMock = apiForFixture(fixture, { failDetail: 1 });
    await renderScreen({ ...DEFAULT_META_FILTERS, tab: "legend" });
    await waitUntil(() => query("stats-detail-error") !== null);
    expect(query("stats-detail-error")!.getAttribute("role")).toBe("alert");
    expect(query("stats-detail-error")!.textContent).toContain("rest of the page is up to date");
    expect(query("stats-matchups-section")).not.toBeNull();
    expect(query("stats-cards-section")).toBeNull();
    await act(async () => {
      query("stats-detail-retry")!.click();
    });
    await waitUntil(() => query("stats-cards-section") !== null);
    expect(query("stats-detail-error")).toBeNull();
    const overviewCalls = fetchMock.mock.calls.filter((call) =>
      String(call[0]).startsWith("/api/stats/meta?"),
    );
    expect(overviewCalls).toHaveLength(1);
  });

  it("shows the load error with Try again and recovers", async () => {
    const fixture = makeDefaultMetaFixture();
    apiForFixture(fixture, { failOverview: 1 });
    await renderScreen();
    await waitUntil(() => query("stats-error") !== null);
    expect(query("stats-error")!.getAttribute("role")).toBe("alert");
    expect(query("stats-error")!.textContent).toContain("Couldn't load the stats");
    expect(query("stats-error")!.textContent).toContain("Your filters are kept.");
    await act(async () => {
      query("stats-retry")!.click();
    });
    await waitUntil(() => query("stats-tier-table") !== null);
    expect(query("stats-error")).toBeNull();
  });

  it("shows the session expired screen with Sign in preserving path and filters", async () => {
    apiForFixture(makeDefaultMetaFixture(), { unauthorizedOverview: true });
    const filters: MetaStatsFilters = {
      ...DEFAULT_META_FILTERS,
      tab: "legend",
      mode: "casual",
      period: "7d",
      legend: "Annie - Dark Child",
    };
    await renderScreen(filters);
    await waitUntil(() => query("stats-session-expired") !== null);
    expect(query("stats")!.getAttribute("data-state")).toBe("unauthorized");
    expect(query("stats-error")).toBeNull();
    expect(query("stats-retry")).toBeNull();
    expect(query("stats-bar")).toBeNull();
    expect(query("stats-sign-in")!.getAttribute("href")).toBe(
      `/login?next=${encodeURIComponent(filtersHref(filters))}`,
    );
  });

  it("shows the session expired screen when the Legend detail gets a 401", async () => {
    const fixture = makeDefaultMetaFixture();
    apiForFixture(fixture, { unauthorizedDetail: true });
    await renderScreen({ ...DEFAULT_META_FILTERS, tab: "legend" });
    await waitUntil(() => query("stats-session-expired") !== null);
    expect(query("stats-sign-in")!.getAttribute("href")).toBe(
      `/login?next=${encodeURIComponent("/stats?tab=legend")}`,
    );
  });

  it("renders the loading skeleton and the slow notice after 2 seconds", async () => {
    vi.useFakeTimers();
    stubApi(() => new Promise<Response>(() => {}));
    await act(async () => {
      root.render(<StatsScreen filters={DEFAULT_META_FILTERS} />);
    });
    expect(query("stats-loading")).not.toBeNull();
    expect(query("stats-loading")!.getAttribute("aria-busy")).toBe("true");
    expect(container.querySelector('[role="status"]')?.textContent).toContain("Loading stats");
    expect(queryAll("stats-skeleton-row")).toHaveLength(9);
    expect(query("stats-slow")).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(2100);
    });
    expect(query("stats-slow")?.textContent).toContain("Still loading");
  });

  it("shows cached numbers offline with the last update time", async () => {
    const fixture = makeDefaultMetaFixture();
    const detail = fixture.details[fixture.overview.legends[0]!.legend]!;
    window.localStorage.setItem(
      overviewCacheKey(DEFAULT_META_FILTERS),
      JSON.stringify({ data: fixture.overview, cachedAt: Date.now() }),
    );
    window.localStorage.setItem(
      detailCacheKey(DEFAULT_META_FILTERS, detail.legend),
      JSON.stringify({ data: detail, cachedAt: Date.now() }),
    );
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    const fetchMock = stubApi(() => jsonResponse({ error: "offline" }, 503));
    await renderScreen();
    await waitUntil(() => query("stats-tier-table") !== null);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(query("stats-offline")!.getAttribute("role")).toBe("status");
    expect(query("stats-offline")!.textContent).toContain("You're offline");
    expect(query("stats-offline")!.textContent).toContain("These are the last numbers");
    expect(query("stats-sample")!.textContent).toContain(
      fixture.overview.matches.toLocaleString("en-US"),
    );
    await act(async () => {
      query("stats-tab-legend")!.click();
    });
    await waitUntil(() => query("stats-legend-view") !== null);
    await waitUntil(() => query("stats-cards-section") !== null);
    expect(query("stats-offline")).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("follows a direct link with tab, mode, period and Legend", async () => {
    const fixture = makeDefaultMetaFixture();
    const fetchMock = apiForFixture(fixture);
    const filters: MetaStatsFilters = {
      tab: "matchups",
      mode: "casual",
      period: "30d",
      season: null,
      legend: "Garen - Might of Demacia",
    };
    await renderScreen(filters);
    await waitUntil(() => query("stats-matchup-grid") !== null);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/stats/meta?period=30d&mode=casual");
    expect((query("stats-matchup-legend-select") as HTMLSelectElement).value).toBe(
      "Garen - Might of Demacia",
    );
    expect(query("stats-tab-matchups")!.getAttribute("aria-selected")).toBe("true");
    expect((query("stats-mode-casual") as HTMLButtonElement).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("never exposes raw card details outside the contract", async () => {
    const fixture = makeDefaultMetaFixture();
    const fetchMock = stubApi((url) => {
      if (url.pathname === "/api/stats/meta") {
        return jsonResponse({
          ...fixture.overview,
          email: "player@riftbound.test",
          accountId: "11111111-1111-4111-8111-111111111111",
          legends: fixture.overview.legends.map((legend) => ({
            ...legend,
            deckName: "Secret Deck",
          })),
        });
      }
      return jsonResponse(fixture.details[url.searchParams.get("legend") ?? ""] ?? {});
    });
    await renderScreen({ ...DEFAULT_META_FILTERS, tab: "legend" });
    await waitUntil(() => query("stats-cards-section") !== null);
    const text = container.textContent ?? "";
    expect(text).not.toContain("player@riftbound.test");
    expect(text).not.toContain("11111111-1111-4111-8111");
    expect(text).not.toContain("Secret Deck");
    expect(fetchMock).toHaveBeenCalled();
  });

  it("shows one order note in old Matchups cells and leaves percent and games", async () => {
    apiForFixture(makeOldMatchesFixture());
    await renderScreen({ ...DEFAULT_META_FILTERS, tab: "matchups" });
    await waitUntil(() => query("stats-matchup-grid") !== null);
    expect(query("stats-matrix-order-note")?.textContent).toBe(
      "Going 1st / 2nd not tracked yet for these matches.",
    );
    const grid = query("stats-matchup-grid")!;
    expect(grid.textContent).not.toContain("Not tracked yet");
    const trackedCells = [
      ...grid.querySelectorAll<HTMLElement>('[data-testid="stats-matrix-cell"]'),
    ];
    expect(trackedCells.length).toBeGreaterThan(0);
    expect(trackedCells.some((cell) => cell.textContent?.includes("%"))).toBe(true);
  });

  it("shows – / – only in cells without order when just part of the matchups has order", async () => {
    const base = makeDefaultMetaFixture();
    const targetIndex = base.overview.cells.findIndex((cell) => cell.games >= 20);
    const cells = base.overview.cells.map((cell, index) =>
      index === targetIndex
        ? { ...cell, first: { games: 0, wins: 0 }, second: { games: 0, wins: 0 } }
        : cell,
    );
    const fixture = { ...base, overview: { ...base.overview, cells } };
    apiForFixture(fixture);
    await renderScreen({ ...DEFAULT_META_FILTERS, tab: "matchups" });
    await waitUntil(() => query("stats-matchup-grid") !== null);
    expect(query("stats-matrix-order-note")).toBeNull();
    expect(query("stats-matchup-grid")!.textContent).toContain("– / –");
  });
});
