/**
 * Textos e números da tela `/you` (#1311): a data entra como argumento e sai no
 * fuso de quem lê, a temporada vem da API e o % de vitórias só existe a partir
 * de 10 partidas.
 */
import { describe, expect, it } from "vitest";
import {
  countLabel,
  dayLabel,
  delta,
  durationLabel,
  emptyMatchesText,
  endedLabel,
  legendNames,
  matchLength,
  plural,
  scoreLabel,
  seasonEndsLabel,
  seasonName,
  sinceLabel,
  streakLabel,
  timeLabel,
  winRateLabel,
} from "@/app/you/you-text";

// Datas locais de propósito: os rótulos usam o calendário de quem lê.
const at = (month: number, day: number, hour: number, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute).toISOString();
const NOW = new Date(2026, 11, 22, 18, 0).getTime();

describe("dates and durations", () => {
  it("names today, yesterday and older days in the viewer's calendar", () => {
    expect(dayLabel(at(12, 22, 0, 5), NOW)).toBe("Today");
    expect(dayLabel(at(12, 21, 23, 59), NOW)).toBe("Yesterday");
    expect(dayLabel(at(11, 14, 12), NOW)).toBe("Nov 14");
    expect(dayLabel(new Date(2025, 10, 14, 12).toISOString(), NOW)).toBe("Nov 14, 2025");
  });

  it("shows the local 24h time without a leading zero", () => {
    expect(timeLabel(at(12, 22, 9, 31))).toBe("9:31");
    expect(timeLabel(at(12, 22, 15, 19))).toBe("15:19");
    expect(timeLabel(at(12, 22, 0, 4))).toBe("0:04");
  });

  it("rounds the length to whole minutes and never invents turns", () => {
    expect(durationLabel(22 * 60_000 + 20_000)).toBe("22 min");
    expect(durationLabel(59_000)).toBe("<1 min");
    expect(matchLength(11, 22 * 60_000)).toBe("11 turns, 22 min");
    expect(matchLength(1, 60_000)).toBe("1 turn, 1 min");
    expect(matchLength(null, 26 * 60_000)).toBe("26 min");
  });

  it("says when the season ends from the API's last instant", () => {
    const endsAt = "2026-12-31T23:59:59.999Z";
    const day = 86_400_000;
    const end = Date.parse(endsAt);
    expect(seasonEndsLabel(endsAt, end - (9 * day + 13 * 3_600_000))).toBe("season ends in 9d 13h");
    expect(seasonEndsLabel(endsAt, end - (5 * 3_600_000 + 7 * 60_000))).toBe(
      "season ends in 5h 7m",
    );
    expect(seasonEndsLabel(endsAt, end - 3 * 60_000)).toBe("season ends in 3m");
    expect(seasonEndsLabel(endsAt, end)).toBe("season ending now");
  });

  it("names the season and the all-time view", () => {
    expect(seasonName("2026-12")).toBe("December 2026");
    expect(seasonName("all")).toBe("All time");
  });

  it("dates the offline note with the day only when it is not today", () => {
    expect(sinceLabel(new Date(2026, 11, 22, 12, 27).getTime(), NOW)).toBe("12:27");
    expect(sinceLabel(new Date(2026, 11, 21, 12, 27).getTime(), NOW)).toBe("Yesterday, 12:27");
  });
});

describe("numbers", () => {
  it("shows the win rate only from 10 matches, as a whole percent", () => {
    expect(winRateLabel(9, 9)).toBeNull();
    expect(winRateLabel(39, 65)).toBe("60%");
    expect(winRateLabel(5, 10)).toBe("50%");
  });

  it("uses a real minus sign for lost points", () => {
    expect(delta(12)).toEqual({ text: "+12", tone: "up" });
    expect(delta(-11)).toEqual({ text: "−11", tone: "down" });
    expect(delta(0)).toEqual({ text: "0", tone: "down" });
  });

  it("pluralizes wins, losses and matches", () => {
    expect(plural(1, "loss")).toBe("1 loss");
    expect(plural(2, "loss")).toBe("2 losses");
    expect(plural(3, "match")).toBe("3 matches");
    expect(plural(1_200, "win")).toBe("1,200 wins");
    expect(streakLabel({ kind: "win", length: 2 })).toBe("2 wins");
    expect(streakLabel({ kind: "loss", length: 1 })).toBe("1 loss");
    expect(streakLabel(null)).toBeNull();
  });

  it("describes the count of the header by mode", () => {
    expect(countLabel(65, "all")).toBe("65 matches");
    expect(countLabel(1, "ranked")).toBe("1 Ranked match");
    expect(countLabel(4, "casual")).toBe("4 Casual matches");
    expect(countLabel(0, "all")).toBe("no matches yet");
    expect(countLabel(0, "casual")).toBe("no Casual matches");
    expect(countLabel(0, "ranked")).toBe("no Ranked matches");
  });

  it("shows the score only when it was saved", () => {
    expect(scoreLabel({ you: 8, opponent: 6 })).toBe("8–6");
    expect(scoreLabel(null)).toBeNull();
  });
});

describe("how a match ended", () => {
  it("names who conceded or reached the score that was saved", () => {
    expect(endedLabel("concede", "win", null)).toBe("They conceded");
    expect(endedLabel("concede", "loss", null)).toBe("You conceded");
    expect(endedLabel("victory", "win", { you: 8, opponent: 3 })).toBe("You reached 8 points");
    expect(endedLabel("victory", "loss", { you: 5, opponent: 9 })).toBe("They reached 9 points");
  });

  it("does not invent the number of points of a match without a saved score", () => {
    expect(endedLabel("victory", "win", null)).toBe("You reached the Victory Score");
    expect(endedLabel("victory", "loss", null)).toBe("They reached the Victory Score");
  });
});

describe("Legends and empty filters", () => {
  it("uses the short name, with the epithet only when two Legends share it", () => {
    expect([
      ...legendNames(["Annie - Dark Child", "Jinx - Loose Cannon", "Annie - Fiery"]).values(),
    ]).toEqual(["Annie, Dark Child", "Jinx", "Annie, Fiery"]);
  });

  it("says which filter found no matches", () => {
    expect(emptyMatchesText({ legend: null, mode: "casual", season: "2026-12" })).toBe(
      "No Casual matches in December 2026.",
    );
    expect(emptyMatchesText({ legend: "Annie", mode: "ranked", season: "all" })).toBe(
      "No Annie Ranked matches in All time.",
    );
    expect(emptyMatchesText({ legend: "Jinx", mode: "all", season: "2026-11" })).toBe(
      "No Jinx matches in November 2026.",
    );
  });
});
