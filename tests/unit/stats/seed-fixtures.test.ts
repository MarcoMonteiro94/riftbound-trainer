import { describe, expect, it } from "vitest";
import { validateMatchHistoryInput } from "../../../src/lib/sim/online/history";
import {
  STATS_SEED_DEFAULT_SEASON,
  buildStatsSeedData,
  createStatsSeedIdentifiers,
  randomPastStatsSeason,
  statsSeasonTimestamp,
} from "../../support/stats-fixtures";

describe("stats seed fixtures (#1049)", () => {
  it("builds valid history, ranked and leaderboard fixtures for a season", () => {
    const data = buildStatsSeedData();
    expect(data.ids.season).toBe(STATS_SEED_DEFAULT_SEASON);
    const { player, rival, fallback } = data.ids.accounts;
    expect(new Set([player.id, rival.id, fallback.id]).size).toBe(3);
    expect(fallback.displayName).toBeNull();

    expect(data.savedDeck.id).toBe(data.ids.savedDeckId);
    expect(data.savedDeck.ownerId).toBe(rival.id);
    expect(data.savedDeck.cards.length).toBeGreaterThan(0);
    for (const card of data.savedDeck.cards) {
      expect(card.count).toBeGreaterThanOrEqual(1);
      expect(card.count).toBeLessThanOrEqual(12);
    }

    expect(data.history.map((row) => row.mode)).toEqual(["casual", "ranked"]);
    for (const row of data.history) {
      expect(() => validateMatchHistoryInput(row)).not.toThrow();
      expect(row.season).toBe(data.ids.season);
      expect(row.durationMs).toBe(row.finishedAt - row.startedAt);
      expect(row.durationMs).toBeGreaterThan(0);
      expect(row.winnerAccountId).toBe(row.winnerSeat === "p1" ? row.p1AccountId : row.p2AccountId);
      expect(row.p1AccountId).not.toBe(row.p2AccountId);
    }
    const rankedHistory = data.history.find((row) => row.mode === "ranked")!;
    expect(rankedHistory.matchId).toBe(data.rankedMatch.matchId);
    expect(rankedHistory.roomId).toBe(data.ids.roomIds.ranked);

    for (const profile of data.rankedProfiles) {
      expect(profile.season).toBe(data.ids.season);
      expect(profile.games).toBe(profile.wins + profile.losses);
      expect(profile.peakRating).toBeGreaterThanOrEqual(profile.rating);
    }
    const match = data.rankedMatch;
    expect(match.season).toBe(data.ids.season);
    expect(match.accountP1).not.toBe(match.accountP2);
    expect(match.winnerAccountId).toBe(
      match.winnerSeat === "p1" ? match.accountP1 : match.accountP2,
    );
    expect(data.leaderboardOrder.map((row) => row.displayName)).toEqual([
      "Stats Rival",
      "Stats Player",
      "Player",
    ]);
  });

  it("keeps every fixture timestamp inside the requested UTC season", () => {
    for (const season of ["2000-01", "2026-12", "2027-12"]) {
      const start = statsSeasonTimestamp(season);
      const end = statsSeasonTimestamp(season, 380_000);
      expect(new Date(start).toISOString().slice(0, 7)).toBe(season);
      expect(new Date(end).toISOString().slice(0, 7)).toBe(season);
    }
    expect(() => createStatsSeedIdentifiers("2026-13")).toThrow(/YYYY-MM/);
    expect(() => createStatsSeedIdentifiers("0000-01")).toThrow(/YYYY-MM/);
    expect(() => createStatsSeedIdentifiers("2026-1")).toThrow(/YYYY-MM/);
  });

  it("picks random past seasons for parallel isolated E2E seeds", () => {
    expect(randomPastStatsSeason(() => 0)).toBe("1901-01");
    expect(randomPastStatsSeason(() => 0.999999)).toBe("1999-12");
    for (let index = 0; index < 20; index += 1) {
      const season = randomPastStatsSeason();
      expect(season).toMatch(/^(19\d{2})-(0[1-9]|1[0-2])$/);
      expect(Number(season.slice(0, 4))).toBeLessThan(2000);
    }
  });

  it("creates fresh ids for every seed so parallel runs do not collide", () => {
    const first = createStatsSeedIdentifiers("1999-07");
    const second = createStatsSeedIdentifiers("1999-07");
    expect(first.season).toBe("1999-07");
    expect(first.accounts.player.id).not.toBe(second.accounts.player.id);
    expect(first.matchIds.casual).not.toBe(second.matchIds.casual);
    expect(first.savedDeckId).not.toBe(second.savedDeckId);
    expect(first.accounts.player.email).toMatch(/@test\.local$/);
  });
});
