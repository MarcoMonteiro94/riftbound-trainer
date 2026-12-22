import { describe, expect, it } from "vitest";
import { formatPeriodLabel } from "@/lib/stats/format";
import {
  LEADERBOARD_DEFAULT_LIMIT,
  LEADERBOARD_MAX_LIMIT,
  compareLeaderboardRows,
  leaderboardDisplayName,
  parseLeaderboardQueryParams,
  seasonLabel,
  toLeaderboardEntry,
  type LeaderboardRow,
} from "@/lib/leaderboard";

const DEC = Date.UTC(2026, 11, 31, 23, 59, 59, 999);
const JAN = Date.UTC(2027, 0, 1, 0, 0, 0, 0);

const row = (overrides: Partial<LeaderboardRow> = {}): LeaderboardRow => ({
  accountId: "11111111-1111-4111-8111-111111111111",
  displayName: "Player One",
  rating: 1200,
  peakRating: 1200,
  games: 12,
  wins: 7,
  losses: 5,
  legend: null,
  lastMatchAt: null,
  ...overrides,
});

describe("leaderboard season and limit validation (#1048)", () => {
  it("defaults to the current UTC month at the year boundary", () => {
    expect(parseLeaderboardQueryParams(new URLSearchParams(), DEC)).toEqual({
      ok: true,
      value: { season: "2026-12", limit: LEADERBOARD_DEFAULT_LIMIT },
    });
    expect(parseLeaderboardQueryParams(new URLSearchParams(), JAN)).toEqual({
      ok: true,
      value: { season: "2027-01", limit: LEADERBOARD_DEFAULT_LIMIT },
    });
  });

  it("accepts an explicit current or past season and a bounded limit", () => {
    expect(parseLeaderboardQueryParams(new URLSearchParams("season=2025-01&limit=1"), DEC)).toEqual(
      { ok: true, value: { season: "2025-01", limit: 1 } },
    );
    expect(
      parseLeaderboardQueryParams(new URLSearchParams("season=2026-12&limit=100"), DEC),
    ).toEqual({ ok: true, value: { season: "2026-12", limit: 100 } });
    expect(
      parseLeaderboardQueryParams(new URLSearchParams("season=2026-12&limit=500"), DEC),
    ).toEqual({ ok: true, value: { season: "2026-12", limit: 500 } });
    expect(parseLeaderboardQueryParams(new URLSearchParams("limit=025"), DEC)).toEqual({
      ok: true,
      value: { season: "2026-12", limit: 25 },
    });
    expect(parseLeaderboardQueryParams(new URLSearchParams("season=0001-01"), DEC)).toEqual({
      ok: true,
      value: { season: "0001-01", limit: LEADERBOARD_DEFAULT_LIMIT },
    });
    expect(parseLeaderboardQueryParams(new URLSearchParams("season=9999-12"), DEC)).toEqual({
      ok: true,
      value: { season: "9999-12", limit: LEADERBOARD_DEFAULT_LIMIT },
    });
  });

  it.each([
    "0000-01",
    "0000-12",
    "2026-13",
    "2026-00",
    "2026-1",
    "2026-12-01",
    "",
    " 2026-12",
    "abcd-ef",
    "2026-12x",
  ])("rejects invalid season %j with a clear message", (season) => {
    const parsed = parseLeaderboardQueryParams(new URLSearchParams({ season }), DEC);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.field).toBe("season");
      expect(parsed.error).toContain("YYYY-MM");
    }
  });

  it.each(["0", "501", "abc", "1.5", "-1", "", " 10"])(
    "rejects invalid limit %j with a clear message",
    (limit) => {
      const parsed = parseLeaderboardQueryParams(new URLSearchParams({ limit }), DEC);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) {
        expect(parsed.field).toBe("limit");
        expect(parsed.error).toContain("1 to 500");
        expect(LEADERBOARD_MAX_LIMIT).toBe(500);
      }
    },
  );

  it("ignores unrelated query params such as accountId", () => {
    const parsed = parseLeaderboardQueryParams(
      new URLSearchParams("season=2026-12&accountId=22222222-2222-4222-8222-222222222222"),
      DEC,
    );
    expect(parsed).toEqual({
      ok: true,
      value: { season: "2026-12", limit: LEADERBOARD_DEFAULT_LIMIT },
    });
  });
});

describe("leaderboard ordering and projection (#1048)", () => {
  it("sorts rating desc, games desc and account id asc deterministically", () => {
    const rows = [
      row({ accountId: "bbbbbbbb-0000-4000-8000-000000000000", rating: 1350, games: 12 }),
      row({ accountId: "11111111-0000-4000-8000-000000000000", rating: 1350, games: 12 }),
      row({ accountId: "22222222-0000-4000-8000-000000000000", rating: 1350, games: 15 }),
      row({ accountId: "33333333-0000-4000-8000-000000000000", rating: 1500, games: 1 }),
      row({ accountId: "44444444-0000-4000-8000-000000000000", rating: 1250, games: 3 }),
    ];
    const sorted = [...rows].sort(compareLeaderboardRows);
    expect(sorted.map((candidate) => candidate.accountId.slice(0, 1))).toEqual([
      "3",
      "2",
      "1",
      "b",
      "4",
    ]);
    expect(
      [...sorted]
        .reverse()
        .sort(compareLeaderboardRows)
        .map((r) => r.accountId),
    ).toEqual(sorted.map((r) => r.accountId));
  });

  it("projects only public fields, with fallback name and optional legend/last match", () => {
    const entry = toLeaderboardEntry(
      row({
        displayName: "   ",
        games: 9,
        wins: 5,
        losses: 4,
        rating: 1234,
        peakRating: 1300,
        legend: "Ahri",
        lastMatchAt: "2026-12-10T12:00:00.000Z",
      }),
      3,
    );
    expect(entry).toEqual({
      rank: 3,
      displayName: "Player",
      rating: 1234,
      peakRating: 1300,
      games: 9,
      wins: 5,
      losses: 4,
      legend: "Ahri",
      lastMatchAt: "2026-12-10T12:00:00.000Z",
    });
    expect(Object.keys(entry).sort()).toEqual([
      "displayName",
      "games",
      "lastMatchAt",
      "legend",
      "losses",
      "peakRating",
      "rank",
      "rating",
      "wins",
    ]);
    const serialized = JSON.stringify(entry);
    expect(serialized).not.toContain("11111111-1111-4111-8111-111111111111");
    expect(serialized).not.toContain("accountId");
    expect(serialized).not.toContain("@");
  });

  it("uses the Player fallback for null, empty and whitespace names", () => {
    expect(leaderboardDisplayName(null)).toBe("Player");
    expect(leaderboardDisplayName(undefined)).toBe("Player");
    expect(leaderboardDisplayName("")).toBe("Player");
    expect(leaderboardDisplayName("   ")).toBe("Player");
    expect(leaderboardDisplayName("  Ana  ")).toBe("Ana");
  });

  it("formats a UTC season label without depending on the local timezone", () => {
    expect(seasonLabel("2026-12")).toBe("December 2026");
    expect(seasonLabel("2025-01")).toBe("January 2025");
    expect(seasonLabel("2026-01")).toBe("January 2026");
  });

  it("keeps seasons in years 0001-0099 on their real year instead of mapping them to the 1900s", () => {
    expect(seasonLabel("0001-01")).toBe("January 0001");
    expect(seasonLabel("0099-12")).toBe("December 0099");
    expect(seasonLabel("0100-01")).toBe("January 0100");
    expect(seasonLabel("0099-12")).not.toContain("1999");
    expect(`${seasonLabel("0099-12")} (UTC)`).toBe(formatPeriodLabel("season", "0099-12"));
  });

  it("leaves invalid seasons and year 0000 unformatted, matching season validation", () => {
    for (const invalid of ["0000-01", "0000-12", "2026-13", "2026-1", "abcd-ef", ""]) {
      expect(seasonLabel(invalid)).toBe(invalid);
    }
  });
});
