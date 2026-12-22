// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_META_FILTERS,
  META_CACHE_PREFIX,
  MetaStatsApiError,
  deckBuilderHref,
  detailCacheKey,
  fetchMetaLegendDetail,
  fetchMetaOverview,
  filtersHref,
  filtersSearch,
  formatUpdatedClock,
  isAbortError,
  legendApiUrl,
  overviewApiUrl,
  overviewCacheKey,
  parseMetaStatsQueryParams,
  periodFilterLabel,
  popularDeckList,
  readCachedDetail,
  readCachedOverview,
  splitLegendName,
  writeCachedDetail,
  writeCachedOverview,
  type MetaStatsFilters,
} from "@/app/stats/stats-data";
import { metaOverviewSchema } from "@/lib/stats/meta-contract";
import { getCardCatalog, parseDeckText } from "@/lib/sim/cards";
import { makeDefaultMetaFixture, makeEmptyMetaFixture } from "@tests/support/meta-fixtures";

const fixture = makeDefaultMetaFixture();
const overview = fixture.overview;
const detail = fixture.details[overview.legends[0]!.legend]!;

const reader = (query: string) => new URLSearchParams(query);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("meta stats URL filters (#1290)", () => {
  it("defaults to Tier list, Ranked and Season", () => {
    expect(parseMetaStatsQueryParams(reader(""))).toEqual({
      ok: true,
      value: DEFAULT_META_FILTERS,
    });
  });

  it("reads tab, mode, period, season and legend; legend without tab opens By Legend", () => {
    expect(
      parseMetaStatsQueryParams(
        reader(
          "tab=matchups&mode=casual&period=30d&season=2031-03&legend=Annie%20-%20Dark%20Child",
        ),
      ),
    ).toEqual({
      ok: true,
      value: {
        tab: "matchups",
        mode: "casual",
        period: "30d",
        season: "2031-03",
        legend: "Annie - Dark Child",
      },
    });
    expect(parseMetaStatsQueryParams(reader("legend=Annie%20-%20Dark%20Child"))).toEqual({
      ok: true,
      value: { ...DEFAULT_META_FILTERS, tab: "legend", legend: "Annie - Dark Child" },
    });
  });

  it("falls back to Tier list for an unknown tab and ignores unknown params", () => {
    const parsed = parseMetaStatsQueryParams(
      reader("tab=champions&accountId=22222222-2222-4222-8222-222222222222"),
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.tab).toBe("tier");
      expect(JSON.stringify(parsed.value)).not.toContain("22222222");
    }
  });

  it("rejects invalid period, season or mode with English messages", () => {
    expect(parseMetaStatsQueryParams(reader("period=year"))).toMatchObject({
      ok: false,
      field: "period",
    });
    expect(parseMetaStatsQueryParams(reader("period=year"))).toMatchObject({
      error: expect.stringContaining("Period must be one of"),
    });
    expect(parseMetaStatsQueryParams(reader("season=2031-13"))).toMatchObject({
      ok: false,
      field: "season",
      error: expect.stringContaining("YYYY-MM"),
    });
    expect(parseMetaStatsQueryParams(reader("mode=bogus"))).toMatchObject({
      ok: false,
      field: "mode",
      error: expect.stringContaining("Mode must be one of"),
    });
  });

  it("builds canonical hrefs with non-default filters only", () => {
    const filters: MetaStatsFilters = {
      tab: "legend",
      mode: "casual",
      period: "all",
      season: null,
      legend: "Annie - Dark Child",
    };
    expect(filtersSearch(filters)).toBe(
      "tab=legend&mode=casual&period=all&legend=Annie+-+Dark+Child",
    );
    expect(filtersHref(DEFAULT_META_FILTERS)).toBe("/stats");
    expect(filtersHref({ ...DEFAULT_META_FILTERS, period: "season", season: "2031-03" })).toBe(
      "/stats?season=2031-03",
    );
    expect(filtersHref({ ...DEFAULT_META_FILTERS, period: "7d" })).toBe("/stats?period=7d");
  });

  it("builds API URLs with only the query params the contract accepts", () => {
    expect(overviewApiUrl({ ...DEFAULT_META_FILTERS, season: "2031-03" })).toBe(
      "/api/stats/meta?period=season&mode=ranked&season=2031-03",
    );
    expect(
      overviewApiUrl({
        ...DEFAULT_META_FILTERS,
        tab: "matchups",
        mode: "all",
        period: "30d",
        season: "2031-03",
        legend: "Annie - Dark Child",
      }),
    ).toBe("/api/stats/meta?period=30d&mode=all");
    expect(
      legendApiUrl({ ...DEFAULT_META_FILTERS, mode: "casual", period: "7d" }, "Annie - Dark Child"),
    ).toBe("/api/stats/meta/legend?period=7d&mode=casual&legend=Annie+-+Dark+Child");
  });
});

describe("meta stats API client (#1290)", () => {
  it("fetches overview and detail with session credentials and no-store", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      return Promise.resolve(
        new Response(JSON.stringify(url.includes("/legend") ? detail : overview), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    await expect(fetchMetaOverview(DEFAULT_META_FILTERS, signal)).resolves.toEqual(overview);
    await expect(
      fetchMetaLegendDetail(DEFAULT_META_FILTERS, overview.legends[0]!.legend, signal),
    ).resolves.toEqual(detail);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/stats/meta?period=season&mode=ranked",
      expect.objectContaining({
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal,
      }),
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      legendApiUrl(DEFAULT_META_FILTERS, overview.legends[0]!.legend),
    );
  });

  it("drops extra fields outside the contract", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            ...overview,
            email: "player@riftbound.test",
            accountId: "11111111-1111-4111-8111-111111111111",
            legends: [{ ...overview.legends[0], deckId: "22222222-2222-4222-8222-222222222222" }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    const payload = await fetchMetaOverview(DEFAULT_META_FILTERS);
    expect(metaOverviewSchema.parse(payload)).toEqual(payload);
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("player@riftbound.test");
    expect(serialized).not.toContain("11111111-1111-4111-8111");
    expect(serialized).not.toContain("22222222-2222-4222-8222");
  });

  it("surfaces non-2xx status and malformed payloads as MetaStatsApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: "internal_error" }), { status: 500 }),
        ),
    );
    await expect(fetchMetaOverview(DEFAULT_META_FILTERS)).rejects.toMatchObject({
      name: "MetaStatsApiError",
      status: 500,
    });

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ ...overview, legends: [{ ...overview.legends[0], games: "many" }] }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        ),
    );
    await expect(fetchMetaOverview(DEFAULT_META_FILTERS)).rejects.toBeInstanceOf(MetaStatsApiError);

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: "unknown_legend" }), { status: 404 }),
        ),
    );
    await expect(fetchMetaLegendDetail(DEFAULT_META_FILTERS, "Nobody")).rejects.toMatchObject({
      status: 404,
    });
  });

  it("turns a network failure into MetaStatsApiError(null) and recognizes AbortError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("failed to fetch")));
    const error = await fetchMetaOverview(DEFAULT_META_FILTERS).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(MetaStatsApiError);
    expect((error as MetaStatsApiError).status).toBeNull();
    expect(isAbortError(new DOMException("aborted", "AbortError"))).toBe(true);
    expect(isAbortError({ name: "AbortError" })).toBe(true);
    expect(isAbortError(new Error("boom"))).toBe(false);
  });
});

describe("offline cache, labels and deck builder link (#1290)", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("round-trips a validated overview and detail cache per filter key", () => {
    const filters: MetaStatsFilters = { ...DEFAULT_META_FILTERS, mode: "casual", period: "7d" };
    writeCachedOverview(filters, overview);
    writeCachedDetail(filters, detail);
    expect(overviewCacheKey(filters).startsWith(META_CACHE_PREFIX)).toBe(true);
    expect(detailCacheKey(filters, detail.legend)).toContain(detail.legend);
    const cached = readCachedOverview(filters);
    expect(cached?.data).toEqual(overview);
    expect(cached?.cachedAt).toEqual(expect.any(Number));
    expect(readCachedDetail(filters, detail.legend)?.data).toEqual(detail);
    expect(readCachedDetail(filters, "Nobody")).toBeNull();
    expect(readCachedOverview({ ...filters, mode: "ranked" })).toBeNull();

    window.localStorage.setItem(overviewCacheKey(filters), "{not json");
    expect(readCachedOverview(filters)).toBeNull();
    window.localStorage.setItem(
      overviewCacheKey(filters),
      JSON.stringify({ data: { ...overview, matches: -1 }, cachedAt: 1 }),
    );
    expect(readCachedOverview(filters)).toBeNull();
  });

  it("formats labels and the offline clock deterministically", () => {
    const now = Date.UTC(2031, 2, 22, 12, 0, 0);
    expect(formatUpdatedClock("2031-03-22T10:31:00.000Z", now)).toBe("today at 10:31");
    expect(formatUpdatedClock("2031-03-05T09:05:00.000Z", now)).toBe("Mar 5, 09:05");
    expect(formatUpdatedClock("2030-12-31T23:59:00.000Z", now)).toBe("Dec 31, 2030, 23:59");
    expect(formatUpdatedClock("not-a-date", now)).toBe("not-a-date");
    expect(periodFilterLabel("7d")).toBe("Last 7 days");
    expect(splitLegendName("Annie - Dark Child")).toEqual({
      name: "Annie",
      epithet: "Dark Child",
    });
    expect(splitLegendName("Annie")).toEqual({ name: "Annie", epithet: "" });
  });

  it("opens a popular deck as a list the deck builder parses back", () => {
    const deck = detail.popularDecks[0]!;
    const list = popularDeckList(detail.legend, deck);
    expect(list.champion).toBe(deck.champion);
    expect(list.mainDeck[0]).toEqual({ name: deck.main[0]!.card, count: deck.main[0]!.copies });
    const href = deckBuilderHref(detail.legend, deck);
    expect(href.startsWith("/decks/new?list=")).toBe(true);
    const raw = decodeURIComponent(href.split("?list=")[1]!);
    const parsed = parseDeckText(raw, getCardCatalog());
    expect(parsed.list.legend).toBe(detail.legend);
    expect(parsed.list.champion).toBe(deck.champion);
    expect(parsed.list.mainDeck.length).toBe(deck.main.length);
    expect(parsed.list.runes).toEqual(
      deck.runes.map((entry) => ({ name: entry.card, count: entry.copies })),
    );
    expect(parsed.warnings).toEqual([]);
  });

  it("handles an empty fixture cache shape", () => {
    const empty = makeEmptyMetaFixture();
    expect(metaOverviewSchema.safeParse(empty.overview).success).toBe(true);
    writeCachedOverview(DEFAULT_META_FILTERS, empty.overview);
    expect(readCachedOverview(DEFAULT_META_FILTERS)?.data.matches).toBe(0);
  });
});
