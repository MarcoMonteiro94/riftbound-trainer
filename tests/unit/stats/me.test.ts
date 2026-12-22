import { describe, expect, it } from "vitest";
import {
  ME_MATCH_MODE_ERROR,
  ME_TOP_DECKS_LIMIT,
  isMatchId,
  parseUserMatchesQueryParams,
  parseUserStatsQueryParams,
  playerDisplayName,
  projectUserMatchDetail,
  projectUserMatchItem,
  projectUserStats,
  type UserRankedProfileWithPosition,
} from "@/lib/me-stats";
import { encodeMatchCursor, type StatsMatchRecord } from "@/lib/stats";
import { ALICE, ANNIE_DECK, BOB, GAREN_DECK, match, savedDeck } from "./fixtures";

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const MATCH_UUID = "10000000-0000-4000-8000-000000000001";

function params(query: string): URLSearchParams {
  return new URLSearchParams(query);
}

describe("me-stats helpers (#1100)", () => {
  it("recognizes canonical UUIDs and falls back player names to Player", () => {
    expect(isMatchId(MATCH_UUID)).toBe(true);
    expect(isMatchId(MATCH_UUID.toUpperCase())).toBe(true);
    expect(isMatchId("m1")).toBe(false);
    expect(isMatchId("not-a-uuid")).toBe(false);
    expect(isMatchId(`${MATCH_UUID}0`)).toBe(false);

    expect(playerDisplayName("Rival Two")).toBe("Rival Two");
    expect(playerDisplayName("  Rival Two  ")).toBe("Rival Two");
    expect(playerDisplayName(null)).toBe("Player");
    expect(playerDisplayName(undefined)).toBe("Player");
    expect(playerDisplayName("")).toBe("Player");
    expect(playerDisplayName("   ")).toBe("Player");
  });
});

describe("parseUserMatchesQueryParams (#1100)", () => {
  it("defaults to mode=all, period=all, limit 20 and no cursor", () => {
    const parsed = parseUserMatchesQueryParams(params(""), NOW);
    expect(parsed).toEqual({
      ok: true,
      value: {
        mode: "all",
        range: { period: "all", season: null, startMs: null, endMs: null },
        season: null,
        legend: null,
        cursor: null,
        limit: 20,
      },
    });
  });

  it("parses bounded mode/limit filters and ignores identity params", () => {
    const parsed = parseUserMatchesQueryParams(
      params(`mode=ranked&limit=7&accountId=${BOB}&userId=${BOB}`),
      NOW,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.mode).toBe("ranked");
    expect(parsed.value.limit).toBe(7);
    expect(parsed.value.range).toEqual({
      period: "all",
      season: null,
      startMs: null,
      endMs: null,
    });
    expect(parsed.value).not.toHaveProperty("accountId");
    expect(parsed.value).not.toHaveProperty("userId");
  });

  it.each([
    ["mode=all", "all"],
    ["mode=casual", "casual"],
    ["mode=ranked", "ranked"],
  ] as const)("accepts %s", (query, expected) => {
    const parsed = parseUserMatchesQueryParams(params(query), NOW);
    expect(parsed.ok && parsed.value.mode).toBe(expected);
  });

  it("parses 30d/7d and explicit UTC season ranges with inclusive bounds", () => {
    const thirty = parseUserMatchesQueryParams(params("period=30d"), NOW);
    expect(thirty.ok && thirty.value.range).toEqual({
      period: "30d",
      season: null,
      startMs: NOW - 30 * 86_400_000,
      endMs: NOW,
    });
    const season = parseUserMatchesQueryParams(params("period=season&season=2027-02"), NOW);
    expect(season.ok && season.value.range).toEqual({
      period: "all",
      season: null,
      startMs: null,
      endMs: null,
    });
    expect(season.ok && season.value.season).toBe("2027-02");
    const defaultSeason = parseUserMatchesQueryParams(params("period=season"), NOW);
    expect(defaultSeason.ok && defaultSeason.value.season).toBe("2026-12");
  });

  it("round-trips a valid cursor and rejects invalid ones", () => {
    const cursor = encodeMatchCursor({ finishedAt: NOW, matchId: MATCH_UUID });
    const parsed = parseUserMatchesQueryParams(params(`cursor=${cursor}`), NOW);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.cursor).toEqual({ finishedAt: NOW, matchId: MATCH_UUID });
    }

    for (const raw of ["", "not-base64!", "eyJ2Ijo5fQ"]) {
      const bad = parseUserMatchesQueryParams(params(`cursor=${encodeURIComponent(raw)}`), NOW);
      expect(bad).toEqual({ ok: false, field: "cursor", error: "Invalid cursor." });
    }
  });

  it("rejects a syntactically valid cursor whose match id is not a UUID", () => {
    const cursor = encodeMatchCursor({ finishedAt: NOW, matchId: "m1" });
    const parsed = parseUserMatchesQueryParams(params(`cursor=${cursor}`), NOW);
    expect(parsed).toEqual({ ok: false, field: "cursor", error: "Invalid cursor." });
  });

  it("accepts the last representable timestamp (end of year 9999)", () => {
    const cursor = encodeMatchCursor({
      finishedAt: 253402300799999,
      matchId: MATCH_UUID,
    });
    const parsed = parseUserMatchesQueryParams(params(`cursor=${cursor}`), NOW);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.cursor).toEqual({ finishedAt: 253402300799999, matchId: MATCH_UUID });
    }
  });

  it.each([253402300800000, 8640000000000000, Number.MAX_SAFE_INTEGER])(
    "rejects a cursor timestamp outside representable years 0001..9999: %s",
    (finishedAt) => {
      const raw = Buffer.from(JSON.stringify({ v: 1, t: finishedAt, m: MATCH_UUID })).toString(
        "base64url",
      );
      const parsed = parseUserMatchesQueryParams(params(`cursor=${raw}`), NOW);
      expect(parsed).toEqual({ ok: false, field: "cursor", error: "Invalid cursor." });
    },
  );

  it.each([
    ["mode=other", "mode", ME_MATCH_MODE_ERROR],
    ["mode=", "mode", ME_MATCH_MODE_ERROR],
    ["period=1y", "period", "Period must be one of: 7d, 30d, season, all."],
    ["season=2026-13", "season", "Season must use YYYY-MM (for example 2026-12)."],
    ["period=all&season=26-1", "season", "Season must use YYYY-MM (for example 2026-12)."],
    ["limit=0", "limit", "Limit must be a whole number from 1 to 100."],
    ["limit=101", "limit", "Limit must be a whole number from 1 to 100."],
    ["limit=abc", "limit", "Limit must be a whole number from 1 to 100."],
  ])("returns 400 field/error for %s", (query, field, error) => {
    const parsed = parseUserMatchesQueryParams(params(query), NOW);
    expect(parsed).toEqual({ ok: false, field, error });
  });
});

describe("projectUserMatchItem / projectUserMatchDetail (#1100)", () => {
  it("projects a casual win from the p1 perspective with compact deck summaries", () => {
    const item = projectUserMatchItem({
      record: match({ matchId: MATCH_UUID }),
      accountId: ALICE,
      opponentDisplayName: "Rival Two",
      rankedRatings: {
        p1RatingBefore: 1200,
        p1RatingAfter: 1216,
        p2RatingBefore: 1200,
        p2RatingAfter: 1184,
      },
    });
    expect(item).toEqual({
      matchId: MATCH_UUID,
      mode: "casual",
      result: "win",
      opponent: { displayName: "Rival Two", legend: GAREN_DECK.legend },
      yourDeck: {
        name: ANNIE_DECK.name,
        legend: ANNIE_DECK.legend,
        champion: ANNIE_DECK.champion,
        source: "starter",
      },
      opponentDeck: {
        legend: GAREN_DECK.legend,
        champion: GAREN_DECK.champion,
      },
      durationMs: 3_000,
      startedAt: new Date(1_000).toISOString(),
      finishedAt: new Date(4_000).toISOString(),
      reason: "victory",
      ratingDelta: null,
      season: "2026-12",
      score: null,
      turns: null,
    });
    expect(Object.keys(item!.yourDeck).sort()).toEqual(["champion", "legend", "name", "source"]);
    expect(Object.keys(item!.opponentDeck).sort()).toEqual(["champion", "legend"]);
    expect(JSON.stringify(item)).not.toContain(GAREN_DECK.name);
    expect(JSON.stringify(item)).not.toContain(ALICE);
    expect(JSON.stringify(item)).not.toContain(BOB);
  });

  it("projects from the p2 perspective and swaps own/opponent decks and result", () => {
    const record = match({ winnerSeat: "p1", winnerAccountId: ALICE, endReason: "concede" });
    const item = projectUserMatchItem({
      record,
      accountId: BOB,
      opponentDisplayName: null,
    });
    expect(item?.result).toBe("loss");
    expect(item?.reason).toBe("concede");
    expect(item?.opponent).toBeNull();
    expect(item?.yourDeck.name).toBe(GAREN_DECK.name);
    expect(item?.opponentDeck).toEqual({
      legend: ANNIE_DECK.legend,
      champion: ANNIE_DECK.champion,
    });
  });

  it("uses the saved-deck snapshot even when the deck was renamed or deleted", () => {
    const record = match({
      p1Deck: savedDeck({ name: "Old Saved Name" }),
      p2Deck: savedDeck({ deckId: null, source: "custom", name: "Custom Rival" }),
    });
    const item = projectUserMatchItem({ record, accountId: ALICE, opponentDisplayName: "  " });
    expect(item?.yourDeck).toEqual({
      name: "Old Saved Name",
      legend: "Annie",
      champion: "Annie",
      source: "saved",
    });
    expect(item?.opponent).toEqual({ displayName: "Player", legend: "Annie" });
    expect(item?.opponentDeck).toEqual({
      legend: "Annie",
      champion: "Annie",
    });
    expect(JSON.stringify(item)).not.toContain("dddddddd-dddd-4ddd-8ddd-dddddddddddd");
  });

  it("computes rank delta from the viewer seat only for ranked matches", () => {
    const rankings = {
      p1RatingBefore: 1350,
      p1RatingAfter: 1334,
      p2RatingBefore: 1500,
      p2RatingAfter: 1516,
    };
    const record: StatsMatchRecord = match({
      mode: "ranked",
      season: "2026-12",
      winnerSeat: "p2",
      winnerAccountId: BOB,
    });
    const p1 = projectUserMatchItem({
      record,
      accountId: ALICE,
      opponentDisplayName: "Bob",
      rankedRatings: rankings,
    });
    const p2 = projectUserMatchItem({
      record,
      accountId: BOB,
      opponentDisplayName: "Alice",
      rankedRatings: rankings,
    });
    expect(p1?.result).toBe("loss");
    expect(p1?.ratingDelta).toBe(-16);
    expect(p2?.result).toBe("win");
    expect(p2?.ratingDelta).toBe(16);

    const casual = projectUserMatchItem({
      record: { ...record, mode: "casual" },
      accountId: ALICE,
      opponentDisplayName: "Bob",
      rankedRatings: rankings,
    });
    expect(casual?.ratingDelta).toBeNull();

    const missing = projectUserMatchItem({
      record,
      accountId: ALICE,
      opponentDisplayName: "Bob",
      rankedRatings: null,
    });
    expect(missing?.ratingDelta).toBeNull();
  });

  it("returns null when the account did not play the match", () => {
    const record = match();
    expect(
      projectUserMatchItem({
        record,
        accountId: "33333333-3333-4333-8333-333333333333",
        opponentDisplayName: "Alice",
      }),
    ).toBeNull();
    expect(
      projectUserMatchDetail({
        record,
        accountId: "33333333-3333-4333-8333-333333333333",
        opponentDisplayName: "Alice",
      }),
    ).toBeNull();
  });

  it("adds both players' before/after ratings to the detail only for ranked", () => {
    const rankings = {
      p1RatingBefore: 1350,
      p1RatingAfter: 1334,
      p2RatingBefore: 1500,
      p2RatingAfter: 1516,
    };
    const ranked = match({
      mode: "ranked",
      winnerSeat: "p2",
      winnerAccountId: BOB,
    });
    const p1Detail = projectUserMatchDetail({
      record: ranked,
      accountId: ALICE,
      opponentDisplayName: "Bob",
      rankedRatings: rankings,
    });
    expect(p1Detail?.ratingDelta).toBe(-16);
    expect(p1Detail?.ratings).toEqual({
      you: { before: 1350, after: 1334 },
      opponent: { before: 1500, after: 1516 },
    });
    expect(p1Detail?.details).toBeNull();
    expect(p1Detail?.score).toBeNull();
    expect(p1Detail?.turns).toBeNull();

    const p2Detail = projectUserMatchDetail({
      record: ranked,
      accountId: BOB,
      opponentDisplayName: "Alice",
      rankedRatings: rankings,
    });
    expect(p2Detail?.ratings).toEqual({
      you: { before: 1500, after: 1516 },
      opponent: { before: 1350, after: 1334 },
    });

    const casual = projectUserMatchDetail({
      record: match(),
      accountId: ALICE,
      opponentDisplayName: "Bob",
      rankedRatings: rankings,
    });
    expect(casual?.ratings).toBeNull();
  });
});

describe("projectUserStats (#1310)", () => {
  const savedAnnie = savedDeck({ name: "Annie Burn" });
  const savedAnnieCasual = savedDeck({ name: "Annie Casual" });
  const rankedProfile: UserRankedProfileWithPosition = {
    season: "2026-12",
    rating: 1320,
    peakRating: 1340,
    games: 4,
    wins: 3,
    losses: 1,
    position: 2,
  };
  const novemberProfile: UserRankedProfileWithPosition = {
    season: "2026-11",
    rating: 1512,
    peakRating: 1520,
    games: 3,
    wins: 2,
    losses: 1,
    position: 4,
  };
  const matches: StatsMatchRecord[] = [
    match({
      matchId: "m-nov",
      season: "2026-11",
      finishedAt: 2_000,
      startedAt: 1_000,
      p1Deck: savedDeck({ name: "Annie November" }),
    }),
    match({
      matchId: "m-ranked",
      mode: "ranked",
      season: "2026-12",
      finishedAt: 4_000,
      startedAt: 3_000,
      p1Deck: savedAnnie,
    }),
    match({
      matchId: "m-casual",
      season: "2026-12",
      finishedAt: 5_000,
      startedAt: 4_000,
      winnerSeat: "p2",
      winnerAccountId: BOB,
      p1Deck: savedAnnieCasual,
    }),
  ];
  const point = {
    id: "p1",
    season: "2026-12",
    date: 4_000,
    before: 1500,
    after: 1516,
    result: "win" as const,
    yourLegend: "Annie",
    opponentLegend: "Garen",
    opponentName: "Bob",
  };

  it("projects season totals, last10, legends, ranked, points and legacy fields", () => {
    const payload = projectUserStats({
      accountId: ALICE,
      mode: "all",
      season: "2026-12",
      currentSeason: "2026-12",
      matches,
      ranked: rankedProfile,
      previousRanked: novemberProfile,
      previousSeason: "2026-11",
      points: [point],
    });
    expect(payload).toEqual({
      season: "2026-12",
      seasonEndsAt: "2026-12-31T23:59:59.999Z",
      seasons: ["2026-12", "2026-11"],
      totals: { games: 2, wins: 1, losses: 1, winRate: 0.5 },
      streak: { kind: "loss", length: 1 },
      last10: ["loss", "win"],
      legends: [
        {
          legend: "Annie",
          games: 2,
          wins: 1,
          losses: 1,
          lastDeckName: "Annie Casual",
        },
      ],
      ranked: {
        season: "2026-12",
        position: 2,
        points: 1320,
        peak: 1340,
        wins: 3,
        losses: 1,
        games: 4,
        final: false,
        rating: 1320,
        peakRating: 1340,
        rank: 2,
      },
      points: [
        {
          id: "p1",
          season: "2026-12",
          date: new Date(4_000).toISOString(),
          before: 1500,
          after: 1516,
          result: "win",
          yourLegend: "Annie",
          opponentLegend: "Garen",
          opponentName: "Bob",
        },
      ],
      previous: null,
      games: 3,
      wins: 2,
      losses: 1,
      winRate: 2 / 3,
      byMode: {
        casual: { games: 2, wins: 1, losses: 1, winRate: 0.5 },
        ranked: { games: 1, wins: 1, losses: 0, winRate: 1 },
      },
      topDecks: [
        {
          deckSource: "saved",
          deckId: savedDeck().deckId,
          deckName: "Annie Casual",
          legend: "Annie",
          champion: "Annie",
          games: 3,
          wins: 2,
          losses: 1,
          lowSample: true,
        },
      ],
    });
    expect(ME_TOP_DECKS_LIMIT).toBe(5);
    expect(JSON.stringify(payload)).not.toContain("accountId");
  });

  it("filters totals by mode and season, keeps ranked independent and empties points in casual", () => {
    const payload = projectUserStats({
      accountId: ALICE,
      mode: "casual",
      season: "2026-12",
      currentSeason: "2026-12",
      matches,
      ranked: rankedProfile,
      previousRanked: novemberProfile,
      previousSeason: "2026-11",
      points: [point],
    });
    expect(payload.totals).toEqual({ games: 1, wins: 0, losses: 1, winRate: 0 });
    expect(payload.last10).toEqual(["loss"]);
    expect(payload.streak).toEqual({ kind: "loss", length: 1 });
    expect(payload.legends).toEqual([
      { legend: "Annie", games: 1, wins: 0, losses: 1, lastDeckName: "Annie Casual" },
    ]);
    expect(payload.points).toEqual([]);
    expect(payload.ranked).toEqual({
      season: "2026-12",
      position: 2,
      points: 1320,
      peak: 1340,
      wins: 3,
      losses: 1,
      games: 4,
      final: false,
      rating: 1320,
      peakRating: 1340,
      rank: 2,
    });
    expect(payload.games).toBe(3);
  });

  it("shows last season's summary when the current season still has no matches", () => {
    const payload = projectUserStats({
      accountId: ALICE,
      mode: "all",
      season: "2026-12",
      currentSeason: "2026-12",
      matches: [matches[0]!],
      ranked: null,
      previousRanked: novemberProfile,
      previousSeason: "2026-11",
      points: [],
    });
    expect(payload.totals).toEqual({ games: 0, wins: 0, losses: 0, winRate: null });
    expect(payload.ranked).toBeNull();
    expect(payload.previous).toEqual({
      season: "2026-11",
      position: 4,
      points: 1512,
      peak: 1520,
      totals: { games: 1, wins: 1, losses: 0, winRate: 1 },
      last10: ["win"],
    });
  });

  it("marks ended seasons final, omits seasonEndsAt and never shows previous outside the current season", () => {
    const payload = projectUserStats({
      accountId: ALICE,
      mode: "all",
      season: "2026-11",
      currentSeason: "2026-12",
      matches,
      ranked: novemberProfile,
      previousRanked: null,
      previousSeason: "2026-10",
      points: [],
    });
    expect(payload).not.toHaveProperty("seasonEndsAt");
    expect(payload.previous).toBeNull();
    expect(payload.ranked?.final).toBe(true);
    expect(payload.ranked?.position).toBe(4);
    expect(payload.totals.games).toBe(1);
  });

  it("keeps an honest empty summary for accounts with no matches", () => {
    const empty = { games: 0, wins: 0, losses: 0, winRate: null };
    const payload = projectUserStats({
      accountId: ALICE,
      mode: "all",
      season: "2026-12",
      currentSeason: "2026-12",
      matches: [],
      ranked: null,
      previousRanked: null,
      previousSeason: null,
      points: [],
    });
    expect(payload).toEqual({
      season: "2026-12",
      seasonEndsAt: "2026-12-31T23:59:59.999Z",
      seasons: ["2026-12"],
      totals: empty,
      streak: null,
      last10: [],
      legends: [],
      ranked: null,
      points: [],
      previous: null,
      ...empty,
      byMode: { casual: empty, ranked: empty },
      topDecks: [],
    });
  });
});

describe("parseUserStatsQueryParams (#1310)", () => {
  it("defaults to mode all and the current UTC season", () => {
    expect(parseUserStatsQueryParams(params(""), NOW)).toEqual({
      ok: true,
      value: { mode: "all", season: "2026-12", currentSeason: "2026-12" },
    });
  });

  it("accepts ranked/casual, explicit seasons and season=all", () => {
    expect(parseUserStatsQueryParams(params("mode=ranked&season=2026-11"), NOW)).toEqual({
      ok: true,
      value: { mode: "ranked", season: "2026-11", currentSeason: "2026-12" },
    });
    expect(parseUserStatsQueryParams(params("mode=casual&season=all"), NOW)).toEqual({
      ok: true,
      value: { mode: "casual", season: "all", currentSeason: "2026-12" },
    });
  });

  it.each([
    ["mode=other", "mode"],
    ["mode=", "mode"],
    ["season=2026-13", "season"],
    ["season=0000-01", "season"],
    ["season=", "season"],
  ])("rejects %s with English copy", (query, field) => {
    const parsed = parseUserStatsQueryParams(params(query), NOW);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.field).toBe(field);
      expect(parsed.error.length).toBeGreaterThan(0);
    }
  });
});
