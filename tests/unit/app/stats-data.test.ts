import { afterEach, describe, expect, it, vi } from "vitest";
import {
  StatsApiError,
  fetchGlobalStats,
  globalStatsPayloadSchema,
  isAbortError,
  statsApiUrl,
} from "@/app/stats/stats-data";
import { STATS_PAYLOAD } from "./stats-payloads";
import { jsonResponse } from "./you-fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("stats client URLs and API contract (#1133)", () => {
  it("builds the authenticated global stats URL from URL filters only", () => {
    expect(statsApiUrl({ period: "all", mode: "all", season: null })).toBe(
      "/api/stats/global?period=all&mode=all",
    );
    expect(statsApiUrl({ period: "season", mode: "casual", season: "2031-03" })).toBe(
      "/api/stats/global?period=season&mode=casual&season=2031-03",
    );
    expect(statsApiUrl({ period: "7d", mode: "ranked", season: null })).toBe(
      "/api/stats/global?period=7d&mode=ranked",
    );
  });

  it("fetches with session credentials and no-store, and drops fields outside the contract", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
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
        legends: [
          {
            ...STATS_PAYLOAD.legends[0],
            accountId: "33333333-3333-4333-8333-333333333333",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    const payload = await fetchGlobalStats(
      { period: "season", mode: "all", season: "2031-03" },
      signal,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/stats/global?period=season&mode=all&season=2031-03",
      expect.objectContaining({
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal,
      }),
    );
    expect(payload).toEqual(STATS_PAYLOAD);
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("player@riftbound.test");
    expect(serialized).not.toContain("11111111-1111-4111-8111");
    expect(serialized).not.toContain("22222222-2222-4222-8222");
    expect(serialized).not.toContain("Incinerate");
  });

  it("surfaces non-2xx status and malformed payloads as StatsApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ error: "internal_error" }, 500)),
    );
    await expect(
      fetchGlobalStats({ period: "all", mode: "all", season: null }),
    ).rejects.toMatchObject({ name: "StatsApiError", status: 500 });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          ...STATS_PAYLOAD,
          totals: { ...STATS_PAYLOAD.totals, matches: "25" },
        }),
      ),
    );
    await expect(
      fetchGlobalStats({ period: "all", mode: "all", season: null }),
    ).rejects.toBeInstanceOf(StatsApiError);
  });

  it("rejects a win rate outside [0, 1] and a missing distribution season", () => {
    expect(
      globalStatsPayloadSchema.safeParse({
        ...STATS_PAYLOAD,
        totals: { ...STATS_PAYLOAD.totals, winRate: 1.5 },
      }).success,
    ).toBe(false);
    expect(
      globalStatsPayloadSchema.safeParse({
        ...STATS_PAYLOAD,
        rankedDistribution: { ...STATS_PAYLOAD.rankedDistribution, season: "bad" },
      }).success,
    ).toBe(false);
  });

  it("recognizes AbortError from DOMException and plain objects", () => {
    expect(isAbortError(new DOMException("aborted", "AbortError"))).toBe(true);
    expect(isAbortError({ name: "AbortError" })).toBe(true);
    expect(isAbortError(new Error("boom"))).toBe(false);
  });
});
