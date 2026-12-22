import { describe, expect, it } from "vitest";
import type { LeaderboardEntry } from "@/lib/leaderboard";
import {
  endsInLabel,
  lastMatchLabel,
  legendOptions,
  loadedAtLabel,
  monthName,
  monthAfter,
  nextUp,
  previousSeason,
  rankBar,
  winRate,
} from "@/app/leaderboard/leaderboard-text";

const entry = (overrides: Partial<LeaderboardEntry> = {}): LeaderboardEntry => ({
  rank: 1,
  displayName: "Player One",
  rating: 1688,
  peakRating: 1700,
  games: 20,
  wins: 12,
  losses: 8,
  legend: null,
  lastMatchAt: null,
  ...overrides,
});

describe("leaderboard text (#1300)", () => {
  it("shows the win rate only from 10 games", () => {
    expect(winRate(9, 9)).toBeNull();
    expect(winRate(7, 10)).toBe("70.0%");
    expect(winRate(106, 151)).toBe("70.2%");
  });

  it("counts down to the next UTC month", () => {
    expect(endsInLabel("2026-12", Date.UTC(2026, 11, 22, 11, 0))).toBe("ends in 9d 13h");
    expect(endsInLabel("2026-12", Date.UTC(2026, 11, 31, 10, 55))).toBe("ends in 13h 5m");
    expect(endsInLabel("2026-12", Date.UTC(2026, 11, 31, 23, 55))).toBe("ends in 5m");
    expect(endsInLabel("2026-12", Date.UTC(2027, 0, 1, 0, 0))).toBe("ending now");
  });

  it("names the months around a season", () => {
    expect(monthName("2026-12")).toBe("December");
    expect(monthAfter("2026-12")).toBe("January");
    expect(monthAfter("2026-11")).toBe("December");
    expect(previousSeason(["2026-12", "2026-11", "2026-09"], "2026-12")).toBe("2026-11");
    expect(previousSeason(["2026-12"], "2026-12")).toBeNull();
  });

  it("dates the last match in the viewer's clock", () => {
    const now = new Date(2026, 11, 22, 18, 0).getTime();
    const at = (...parts: [number, number, number, number, number]) =>
      new Date(...parts).toISOString();
    expect(lastMatchLabel(at(2026, 11, 22, 10, 12), { now, past: false })).toBe("Today, 10:12");
    expect(lastMatchLabel(at(2026, 11, 21, 23, 5), { now, past: false })).toBe("Yesterday, 23:05");
    expect(lastMatchLabel(at(2026, 11, 20, 21, 14), { now, past: false })).toBe("Dec 20, 21:14");
    expect(lastMatchLabel(at(2026, 10, 30, 9, 0), { now, past: true })).toBe("Nov 30");
    expect(lastMatchLabel(null, { now, past: false })).toBeNull();
  });

  it("says when the ranking on screen was loaded", () => {
    const now = new Date(2026, 11, 22, 18, 0).getTime();
    expect(loadedAtLabel(new Date(2026, 11, 22, 10, 31).getTime(), now)).toBe("today at 10:31");
    expect(loadedAtLabel(new Date(2026, 11, 21, 23, 50).getTime(), now)).toBe("Dec 21 at 23:50");
  });

  it("names the next player to pass, a tie or your lead", () => {
    const me = entry({ rank: 34 });
    const ahead = entry({ rank: 33, displayName: "juke.box", rating: 1691 });
    expect(nextUp([], me, ahead)).toEqual({ kind: "behind", points: 3, player: ahead });
    expect(nextUp([], me, { ...ahead, rating: 1688 })).toEqual({
      kind: "tied",
      points: 0,
      player: { ...ahead, rating: 1688 },
    });
    const second = entry({ rank: 2, displayName: "tideturner_77", rating: 1600 });
    expect(nextUp([me, second], me, null)).toEqual({ kind: "lead", points: 88, player: second });
    expect(nextUp([me], me, null)).toBeNull();
  });

  it("measures the way to the next rank", () => {
    expect(rankBar(1688)).toEqual({
      tier: "gold",
      name: "Gold",
      floor: 1600,
      percent: 88,
      next: { name: "Platinum", points: 12 },
      label: "12 points to Platinum",
    });
    expect(rankBar(1699).label).toBe("1 point to Platinum");
    expect(rankBar(1500).percent).toBe(3);
    expect(rankBar(2141)).toMatchObject({ tier: "master", percent: 100, next: null });
    expect(rankBar(2141).label).toBe("Top rank");
  });

  it("lists the Legends on the board by short name, telling apart the shared ones", () => {
    const options = legendOptions(
      [
        entry({ legend: "Sett - The Boss" }),
        entry({ legend: "Lux - Light of Demacia" }),
        entry({ legend: "Irelia - Blade Dancer" }),
        entry({ legend: "Lux - Lady of Luminosity" }),
        entry({ legend: "Sett - The Boss" }),
        entry({ legend: null }),
      ],
      "",
    );
    expect(options).toEqual([
      { slug: "irelia-blade-dancer", label: "Irelia" },
      { slug: "lux-lady-of-luminosity", label: "Lux, Lady of Luminosity" },
      { slug: "lux-light-of-demacia", label: "Lux, Light of Demacia" },
      { slug: "sett-the-boss", label: "Sett" },
    ]);
  });

  it("keeps the Legend from the URL in the list even if nobody plays it", () => {
    expect(legendOptions([], "annie-dark-child", ["Annie - Dark Child"])).toEqual([
      { slug: "annie-dark-child", label: "Annie" },
    ]);
    expect(legendOptions([], "not-a-legend", ["Annie - Dark Child"])).toEqual([]);
  });
});
