/**
 * Cliente das APIs do próprio usuário (#1101, #1311): filtros na URL, URLs da
 * API, contrato validado (campo fora dele nunca chega ao DOM) e erros.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  YOU_MODE_ERROR,
  YOU_SEASON_ERROR,
  YouApiError,
  defaultFilters,
  fetchLastMatch,
  fetchUserMatchDetail,
  fetchUserMatches,
  fetchUserStats,
  isAbortError,
  matchDetailPath,
  matchReplayPath,
  matchesApiUrl,
  parseYouFilters,
  statsApiUrl,
  trainingReplayPath,
  youHref,
} from "@/app/you/you-data";
import { DETAIL_FIXTURE, MATCH_FIXTURE, SEASON, STATS_FIXTURE, jsonResponse } from "./you-fixtures";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const parse = (query: string) => parseYouFilters(new URLSearchParams(query), SEASON);

describe("You filters in the URL", () => {
  it("defaults to all modes and the current season", () => {
    expect(parse("")).toEqual({ ok: true, value: defaultFilters(SEASON) });
    expect(defaultFilters(SEASON)).toEqual({ mode: "all", season: SEASON, legend: "" });
  });

  it("reads mode, season and Legend and ignores other params", () => {
    expect(
      parse("mode=ranked&season=2026-11&legend=annie-dark-child&period=30d&accountId=x"),
    ).toEqual({
      ok: true,
      value: { mode: "ranked", season: "2026-11", legend: "annie-dark-child" },
    });
    expect(parse("season=all")).toMatchObject({ ok: true, value: { season: "all" } });
  });

  it.each(["bogus", "", "RANKED"])("rejects the mode %j in English", (mode) => {
    expect(parse(`mode=${mode}`)).toEqual({ ok: false, error: YOU_MODE_ERROR });
  });

  it.each(["2026-13", "december", "", "ALL"])("rejects the season %j in English", (season) => {
    expect(parse(`season=${season}`)).toEqual({ ok: false, error: YOU_SEASON_ERROR });
  });

  it("omits the defaults from the screen URL", () => {
    expect(youHref(defaultFilters(SEASON), SEASON)).toBe("/you");
    expect(youHref({ mode: "casual", season: "all", legend: "jinx-loose-cannon" }, SEASON)).toBe(
      "/you?mode=casual&season=all&legend=jinx-loose-cannon",
    );
  });

  it("asks the API for the same filter, with the Legend by its name", () => {
    // O slug da Legend do filtro da tela não vai para os números.
    const screen = { mode: "all", season: SEASON, legend: "x" } as const;
    expect(statsApiUrl(screen)).toBe("/api/me/stats?mode=all&season=2026-12");
    expect(
      matchesApiUrl(
        { mode: "ranked", season: "all" },
        { legend: "Annie - Dark Child", limit: 12, cursor: "next" },
      ),
    ).toBe("/api/me/matches?mode=ranked&season=all&legend=Annie+-+Dark+Child&limit=12&cursor=next");
    expect(matchDetailPath("abc def")).toBe("/you/matches/abc%20def");
    expect(matchReplayPath("abc def")).toBe("/you/matches/abc%20def/replay");
    expect(trainingReplayPath("1-3")).toBe("/play/replay/1-3");
    expect(matchReplayPath("10000000-0000-4000-8000-000000000001")).toBe(
      "/you/matches/10000000-0000-4000-8000-000000000001/replay",
    );
  });
});

describe("You API client", () => {
  it("fetches stats and drops everything outside the contract", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        ...STATS_FIXTURE,
        email: "player@riftbound.test",
        accountId: "11111111-1111-4111-8111-111111111111",
        legends: [{ ...STATS_FIXTURE.legends[0], deckList: ["Incinerate"] }],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const stats = await fetchUserStats({ mode: "all", season: SEASON, legend: "" });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/me/stats?mode=all&season=2026-12",
      expect.objectContaining({ cache: "no-store", credentials: "same-origin" }),
    );
    expect(stats.totals.games).toBe(65);
    const text = JSON.stringify(stats);
    expect(text).not.toContain("player@riftbound.test");
    expect(text).not.toContain("11111111-1111-4111-8111");
    expect(text).not.toContain("Incinerate");
  });

  it("fetches a page of matches and the last match of any filter", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ items: [MATCH_FIXTURE], nextCursor: "c2" }))
      .mockResolvedValueOnce(jsonResponse({ items: [MATCH_FIXTURE], nextCursor: null }))
      .mockResolvedValueOnce(jsonResponse({ items: [], nextCursor: null }));
    vi.stubGlobal("fetch", fetchMock);
    const page = await fetchUserMatches({ mode: "all", season: SEASON }, { limit: 12 });
    expect(page).toEqual({ items: [MATCH_FIXTURE], nextCursor: "c2" });
    expect(await fetchLastMatch()).toEqual(MATCH_FIXTURE);
    expect(await fetchLastMatch()).toBeNull();
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/me/matches?limit=1");
  });

  it("reads the detail with the opening hand and the old match without it", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(DETAIL_FIXTURE))
        .mockResolvedValueOnce(jsonResponse({ ...MATCH_FIXTURE, ratings: null, details: null })),
    );
    expect(await fetchUserMatchDetail(MATCH_FIXTURE.matchId)).toEqual(DETAIL_FIXTURE);
    expect((await fetchUserMatchDetail(MATCH_FIXTURE.matchId)).details).toBeNull();
  });

  it("surfaces the status of a failed request", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: "not_found" }, 404)));
    await expect(fetchUserMatchDetail("foreign")).rejects.toMatchObject({
      name: "YouApiError",
      status: 404,
    });
  });

  it("rejects a response outside the contract instead of showing partial data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => jsonResponse({ games: 1 })),
    );
    await expect(fetchUserStats({ mode: "all", season: SEASON, legend: "" })).rejects.toMatchObject(
      { status: 200 },
    );
    await expect(
      fetchUserMatches({ mode: "all", season: SEASON }, { limit: 12 }),
    ).rejects.toBeInstanceOf(YouApiError);
  });

  it("recognizes an aborted request", () => {
    expect(isAbortError(new DOMException("aborted", "AbortError"))).toBe(true);
    expect(isAbortError(new Error("boom"))).toBe(false);
  });
});

describe("hasReplay contract (#1425)", () => {
  it("accepts the boolean and rejects a match response without it", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ items: [{ ...MATCH_FIXTURE, hasReplay: true }], nextCursor: null }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const page = await fetchUserMatches({ mode: "all", season: SEASON }, { limit: 12 });
    expect(page.items[0]?.hasReplay).toBe(true);

    const omitted: Record<string, unknown> = { ...MATCH_FIXTURE };
    delete omitted.hasReplay;
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [omitted], nextCursor: null }));
    await expect(
      fetchUserMatches({ mode: "all", season: SEASON }, { limit: 12 }),
    ).rejects.toBeInstanceOf(YouApiError);
  });
});
