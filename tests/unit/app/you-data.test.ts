import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_YOU_FILTERS,
  YOU_MODE_ERROR,
  YOU_PERIOD_ERROR,
  YouApiError,
  buildMatchListUrl,
  deckSourceLabel,
  fetchUserMatchDetail,
  fetchUserMatches,
  fetchUserStats,
  formatIsoUtcDate,
  formatIsoUtcDateTime,
  formatMatchDuration,
  formatRatingDelta,
  formatRecordAria,
  formatWinLoss,
  formatWinRateFor,
  isAbortError,
  lowSampleLabel,
  matchDetailApiUrl,
  matchDetailPath,
  modeLabel,
  parseYouFilters,
  reasonLabel,
  resultLabel,
  youMatchesHref,
  type UserMatchPage,
} from "@/app/you/you-data";
import { DETAIL_FIXTURE, MATCH_FIXTURE, STATS_FIXTURE, jsonResponse } from "./you-fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("you filters and URLs (#1101)", () => {
  it("defaults to all modes and all time when params are absent", () => {
    expect(parseYouFilters(new URLSearchParams())).toEqual({
      ok: true,
      value: DEFAULT_YOU_FILTERS,
    });
    expect(DEFAULT_YOU_FILTERS).toEqual({ mode: "all", period: "all" });
  });

  it("reads mode and period and ignores unrelated params such as accountId", () => {
    expect(
      parseYouFilters(
        new URLSearchParams(
          "mode=ranked&period=30d&accountId=22222222-2222-4222-8222-222222222222&email=a@b.c",
        ),
      ),
    ).toEqual({ ok: true, value: { mode: "ranked", period: "30d" } });
    expect(parseYouFilters(new URLSearchParams("mode=casual&period=season"))).toEqual({
      ok: true,
      value: { mode: "casual", period: "season" },
    });
  });

  it.each(["bogus", "", "RANKED", "all "])("rejects invalid mode %j with English copy", (mode) => {
    const parsed = parseYouFilters(new URLSearchParams({ mode }));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.field).toBe("mode");
      expect(parsed.error).toBe(YOU_MODE_ERROR);
    }
  });

  it.each(["7d", "month", "", "ALL"])("rejects invalid period %j with English copy", (period) => {
    const parsed = parseYouFilters(new URLSearchParams({ period }));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.field).toBe("period");
      expect(parsed.error).toBe(YOU_PERIOD_ERROR);
    }
  });

  it("builds /you filter hrefs with defaults omitted and cursor kept when given", () => {
    expect(youMatchesHref(DEFAULT_YOU_FILTERS)).toBe("/you");
    expect(youMatchesHref({ mode: "ranked", period: "all" })).toBe("/you?mode=ranked");
    expect(youMatchesHref({ mode: "casual", period: "30d" })).toBe("/you?mode=casual&period=30d");
    expect(youMatchesHref({ mode: "ranked", period: "season" }, "abc")).toBe(
      "/you?mode=ranked&period=season&cursor=abc",
    );
  });

  it("builds the S6 match list API url with explicit filters, limit 20 and cursor", () => {
    expect(buildMatchListUrl(DEFAULT_YOU_FILTERS)).toBe(
      "/api/me/matches?mode=all&period=all&limit=20",
    );
    expect(buildMatchListUrl({ mode: "ranked", period: "season" }, "next-token")).toBe(
      "/api/me/matches?mode=ranked&period=season&limit=20&cursor=next-token",
    );
  });

  it("builds encoded detail paths for the page and API", () => {
    expect(matchDetailPath("abc def")).toBe("/you/matches/abc%20def");
    expect(matchDetailApiUrl("abc/def")).toBe("/api/me/matches/abc%2Fdef");
  });
});

describe("you API client contract (#1101)", () => {
  it("fetches and projects stats, dropping fields outside the contract", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        ...STATS_FIXTURE,
        email: "player@riftbound.test",
        accountId: "11111111-1111-4111-8111-111111111111",
        topDecks: [
          {
            ...STATS_FIXTURE.topDecks[0],
            deckId: "22222222-2222-4222-8222-222222222222",
            deckList: ["Incinerate"],
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const stats = await fetchUserStats();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/me/stats",
      expect.objectContaining({ cache: "no-store", credentials: "same-origin" }),
    );
    expect(stats.games).toBe(12);
    expect(stats).not.toHaveProperty("email");
    expect(stats).not.toHaveProperty("accountId");
    expect(JSON.stringify(stats)).not.toContain("player@riftbound.test");
    expect(JSON.stringify(stats)).not.toContain("11111111-1111-4111-8111");
    expect(JSON.stringify(stats)).not.toContain("Incinerate");
  });

  it("fetches a cursor page and returns nextCursor null at the end", async () => {
    const page: UserMatchPage = { items: [MATCH_FIXTURE], nextCursor: null };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(page));
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchUserMatches({ mode: "ranked", period: "30d" }, "token");
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/me/matches?mode=ranked&period=30d&limit=20&cursor=token",
    );
    expect(result.items).toEqual([MATCH_FIXTURE]);
    expect(result.nextCursor).toBeNull();
  });

  it("accepts the canonical detail shape and normalizes flat rating aliases", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(DETAIL_FIXTURE))
      .mockResolvedValueOnce(
        jsonResponse({
          ...MATCH_FIXTURE,
          yourRatingBefore: 1350,
          yourRatingAfter: 1366,
          opponentRatingBefore: 1500,
          opponentRatingAfter: 1484,
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ...MATCH_FIXTURE,
          youRating: { before: 1350, after: 1366 },
          opponentRating: { before: 1500, after: 1484 },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);
    expect(await fetchUserMatchDetail(MATCH_FIXTURE.matchId)).toEqual(DETAIL_FIXTURE);
    expect((await fetchUserMatchDetail(MATCH_FIXTURE.matchId)).ratings).toEqual(
      DETAIL_FIXTURE.ratings,
    );
    expect((await fetchUserMatchDetail(MATCH_FIXTURE.matchId)).ratings).toEqual(
      DETAIL_FIXTURE.ratings,
    );
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/me/matches/${encodeURIComponent(MATCH_FIXTURE.matchId)}`,
    );
  });

  it("surfaces non-2xx status (404 for someone else's match) as YouApiError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: "not_found" }, 404)));
    await expect(fetchUserMatchDetail("foreign")).rejects.toMatchObject({
      name: "YouApiError",
      status: 404,
    });
  });

  it("rejects payloads that break the contract instead of rendering partial data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ games: 1, wins: 0, losses: 0 })),
    );
    await expect(fetchUserStats()).rejects.toMatchObject({ status: 200 });
    await expect(fetchUserMatches(DEFAULT_YOU_FILTERS)).rejects.toBeInstanceOf(YouApiError);
  });

  it("recognizes AbortError from DOMException and plain objects", () => {
    expect(isAbortError(new DOMException("aborted", "AbortError"))).toBe(true);
    expect(isAbortError({ name: "AbortError" })).toBe(true);
    expect(isAbortError(new Error("boom"))).toBe(false);
  });
});

describe("you display formatting (#1101)", () => {
  it("labels results, modes, reasons, deck sources and rating deltas", () => {
    expect(resultLabel("win")).toBe("Won");
    expect(resultLabel("loss")).toBe("Lost");
    expect(modeLabel("casual")).toBe("Casual");
    expect(modeLabel("ranked")).toBe("Ranked");
    expect(reasonLabel("concede")).toBe("Concede");
    expect(reasonLabel("victory")).toBe("Victory");
    expect(deckSourceLabel("starter")).toBe("Starter deck");
    expect(deckSourceLabel("saved")).toBe("Saved deck");
    expect(deckSourceLabel("custom")).toBe("Custom deck");
    expect(formatRatingDelta(16)).toBe("+16");
    expect(formatRatingDelta(-16)).toBe("-16");
    expect(formatRatingDelta(0)).toBe("0");
    expect(formatRatingDelta(null)).toBe("—");
  });

  it("formats records with the games denominator and en dash", () => {
    expect(formatWinLoss(8, 4)).toBe("8–4");
    expect(formatWinRateFor(8, 12)).toBe("67%");
    expect(formatWinRateFor(0, 0)).toBe("—");
    expect(formatRecordAria(1, 2)).toBe("1 win, 2 losses");
    expect(formatRecordAria(2, 1)).toBe("2 wins, 1 loss");
  });

  it("formats durations, UTC dates and low-sample labels deterministically", () => {
    expect(formatMatchDuration(125000)).toBe("2m 05s");
    expect(formatIsoUtcDateTime("2026-12-20T14:05:05.000Z")).toBe("2026-12-20 14:05 UTC");
    expect(formatIsoUtcDate("2026-12-20T14:05:05.000Z")).toBe("2026-12-20");
    expect(formatIsoUtcDateTime("not-a-date")).toBe("—");
    expect(lowSampleLabel(4)).toBe("Low sample");
    expect(lowSampleLabel(5)).toBeNull();
  });
});
