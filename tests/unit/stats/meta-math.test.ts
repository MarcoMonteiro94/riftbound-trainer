import { describe, expect, it } from "vitest";
import {
  metaLegendDetailSchema,
  metaOverviewSchema,
  type MetaCell,
  type MetaLegend,
} from "@/lib/stats/meta-contract";
import {
  META_GROUP_DESCRIPTIONS,
  META_GROUP_LABELS,
  META_MIN_GAMES,
  cellHeat,
  cellHeatBackground,
  findCell,
  findMirror,
  formatMargin,
  formatPercent,
  groupTierRows,
  hasMetaSample,
  intervalPosition,
  marginOfError,
  matchupRows,
  metaGroup,
  metaRatio,
  mirrorFirstWinRate,
  mirrorSecondWinRate,
  mostPlayedLegend,
  sortTierRows,
  tierRows,
  tone,
  topLegends,
} from "@/lib/stats/meta-math";
import {
  makeDefaultMetaFixture,
  makeEmptyMetaFixture,
  makeFewMatchesFixture,
  makeLongNameFixture,
  makeOldMatchesFixture,
  makeOneLegendFixture,
} from "@tests/support/meta-fixtures";

const record = (wins: number, games: number) => ({ games, wins });
const zero = record(0, 0);

function legend(name: string, overrides: Partial<MetaLegend> = {}): MetaLegend {
  return {
    legend: name,
    games: 0,
    wins: 0,
    mirrors: 0,
    players: 0,
    first: zero,
    second: zero,
    medianTurns: null,
    ...overrides,
  };
}

function cell(owner: string, opponent: string, overrides: Partial<MetaCell> = {}): MetaCell {
  return {
    legend: owner,
    opponent,
    games: 0,
    wins: 0,
    first: zero,
    second: zero,
    medianTurns: null,
    ...overrides,
  };
}

describe("meta contract fixtures (#1290)", () => {
  it("all shared fixtures pass the meta contract", () => {
    const fixtures = [
      makeDefaultMetaFixture(),
      makeFewMatchesFixture(),
      makeOneLegendFixture(),
      makeEmptyMetaFixture(),
      makeOldMatchesFixture(),
      makeLongNameFixture(),
    ];
    for (const fixture of fixtures) {
      expect(metaOverviewSchema.safeParse(fixture.overview).success).toBe(true);
      for (const detail of Object.values(fixture.details)) {
        expect(metaLegendDetailSchema.safeParse(detail).success).toBe(true);
      }
    }
  });

  it("keeps inverse cells and the legend totals derived from the cells", () => {
    const { overview } = makeDefaultMetaFixture();
    for (const cell of overview.cells) {
      const inverse = findCell(overview.cells, cell.opponent, cell.legend);
      expect(inverse, `${cell.legend} vs ${cell.opponent}`).toBeDefined();
      expect(inverse!.games).toBe(cell.games);
      expect(inverse!.wins).toBe(cell.games - cell.wins);
      expect(inverse!.first).toEqual({
        games: cell.second.games,
        wins: cell.second.games - cell.second.wins,
      });
      expect(inverse!.second).toEqual({
        games: cell.first.games,
        wins: cell.first.games - cell.first.wins,
      });
    }
    for (const legend of overview.legends) {
      const games = overview.cells
        .filter((entry) => entry.legend === legend.legend)
        .reduce((sum, entry) => sum + entry.games, 0);
      const wins = overview.cells
        .filter((entry) => entry.legend === legend.legend)
        .reduce((sum, entry) => sum + entry.wins, 0);
      expect(legend.games).toBe(games);
      expect(legend.wins).toBe(wins);
    }
  });
});

describe("meta math formulas (#1290)", () => {
  it("exposes the 20-game threshold and the four groups with the approved labels", () => {
    expect(META_MIN_GAMES).toBe(20);
    expect(hasMetaSample(19)).toBe(false);
    expect(hasMetaSample(20)).toBe(true);
    expect(META_GROUP_LABELS).toEqual({
      fav: "Favored",
      even: "Even",
      unf: "Unfavored",
      few: "Not enough games yet",
    });
    expect(META_GROUP_DESCRIPTIONS.fav).toBe("The whole margin of error sits above 50%.");
    expect(metaGroup(16, 20)).toBe("fav");
    expect(metaGroup(10, 20)).toBe("even");
    expect(metaGroup(4, 20)).toBe("unf");
    expect(metaGroup(16, 19)).toBe("few");
  });

  it("computes the 95% margin with the prototype variance floor", () => {
    expect(marginOfError(0, 0)).toBe(0);
    // p = 0: variance floor .02
    expect(marginOfError(0, 20)).toBeCloseTo(1.96 * Math.sqrt(0.02 / 20), 12);
    // p = .5: p(1-p)=.25
    expect(marginOfError(10, 20)).toBeCloseTo(1.96 * Math.sqrt(0.25 / 20), 12);
    expect(marginOfError(5, 100)).toBeCloseTo(1.96 * Math.sqrt(0.0475 / 100), 12);
    expect(() => marginOfError(21, 20)).toThrow(RangeError);
    expect(() => marginOfError(-1, 20)).toThrow(RangeError);
  });

  it("formats ratios and margins and maps tone from the group", () => {
    expect(metaRatio(12, 20)).toBe(0.6);
    expect(metaRatio(0, 0)).toBeNull();
    expect(formatPercent(0.6)).toBe("60.0%");
    expect(formatPercent(0.6, 0)).toBe("60%");
    expect(formatPercent(null)).toBe("–");
    expect(formatMargin(0.1)).toBe("±10.0");
    expect(() => formatPercent(1.2)).toThrow(RangeError);
    expect(tone(16, 20)).toBe("up");
    expect(tone(10, 20)).toBe("neutral");
    expect(tone(4, 20)).toBe("down");
    expect(tone(10, 19)).toBe("muted");
    expect(intervalPosition(0.5)).toBe(50);
    expect(intervalPosition(-1)).toBe(2);
    expect(intervalPosition(2)).toBe(98);
  });

  it("builds cell heat and token-only backgrounds exactly like heat()", () => {
    expect(cellHeat(5, 10)).toEqual({ direction: "neutral", strength: 0, mixPercent: 0 });
    expect(cellHeatBackground(5, 10)).toBe("var(--color-surface-2)");
    const wins = cellHeat(7, 10);
    expect(wins.direction).toBe("up");
    expect(wins.mixPercent).toBeGreaterThanOrEqual(10);
    expect(wins.mixPercent).toBeLessThanOrEqual(44);
    expect(cellHeatBackground(7, 10)).toContain("var(--color-success)");
    expect(cellHeatBackground(3, 10)).toContain("var(--color-danger)");
    expect(cellHeat(8, 10).strength).toBe(1);
  });

  it("derives tier rows with mirror exclusion, play rate and adjusted win rate", () => {
    const legends = [
      legend("Annie", {
        games: 40,
        wins: 28,
        mirrors: 10,
        players: 7,
        first: record(16, 20),
        second: record(12, 20),
        medianTurns: 8,
      }),
      legend("Garen", {
        games: 40,
        wins: 12,
        mirrors: 0,
        players: 5,
        first: record(8, 20),
        second: record(4, 20),
        medianTurns: 9,
      }),
    ];
    const cells = [
      cell("Annie", "Garen", {
        games: 40,
        wins: 28,
        first: record(16, 20),
        second: record(12, 20),
        medianTurns: 8,
      }),
      cell("Garen", "Annie", {
        games: 40,
        wins: 12,
        first: record(12, 20),
        second: record(8, 20),
        medianTurns: 8,
      }),
    ];
    const rows = tierRows(legends, cells);
    expect(rows).toHaveLength(2);
    const annie = rows.find((row) => row.legend === "Annie")!;
    const garen = rows.find((row) => row.legend === "Garen")!;
    // seats = (40+20) + 40 = 100; Annie use = (40 + 20)/100 = 60%
    expect(annie.playRate).toBeCloseTo(0.6, 12);
    expect(garen.playRate).toBeCloseTo(0.4, 12);
    expect(annie.winRate).toBeCloseTo(0.7, 12);
    expect(annie.group).toBe("fav");
    expect(garen.group).toBe("unf");
    expect(annie.adjusted).toBeCloseTo((28 + 0.7 * 12) / 52, 12);
    expect(garen.adjusted).toBeCloseTo((12 + 0.3 * 12) / 52, 12);
    expect(annie.orderTracked).toBe(true);
  });

  it("handles a lone legend with only mirrors: zero games, mirrors excluded, no adjusted", () => {
    const rows = tierRows(
      [
        legend("Annie", {
          mirrors: 31,
          players: 6,
          first: zero,
          second: zero,
          medianTurns: 8,
        }),
      ],
      [],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.games).toBe(0);
    expect(rows[0]!.mirrors).toBe(31);
    expect(rows[0]!.group).toBe("few");
    expect(rows[0]!.adjusted).toBeNull();
    expect(rows[0]!.playRate).toBe(1);
    expect(rows[0]!.orderTracked).toBe(false);
  });

  it("sorts tier rows by each header with deterministic tie breaks and groups them in order", () => {
    const rows = tierRows(
      [
        legend("Beta", {
          games: 30,
          wins: 21,
          players: 9,
          first: record(11, 15),
          second: record(10, 15),
          medianTurns: 7,
        }),
        legend("Alpha", {
          games: 30,
          wins: 8,
          players: 12,
          first: record(6, 15),
          second: record(2, 15),
          medianTurns: 9,
        }),
        legend("Gamma", { games: 5, wins: 4, players: 2 }),
      ],
      [
        cell("Beta", "Alpha", { games: 30, wins: 21 }),
        cell("Alpha", "Beta", { games: 30, wins: 9 }),
      ],
    );
    expect(sortTierRows(rows, "games").map((row) => row.legend)).toEqual([
      "Alpha",
      "Beta",
      "Gamma",
    ]);
    expect(sortTierRows(rows, "players")[0]!.legend).toBe("Alpha");
    expect(sortTierRows(rows, "wr").map((row) => row.legend)).toEqual(["Gamma", "Beta", "Alpha"]);
    expect(sortTierRows(rows, "players").find((row) => row.legend === "Gamma")).toBeDefined();
    const groups = groupTierRows(sortTierRows(rows, "wr"));
    expect(groups.map((group) => group.group)).toEqual(["fav", "unf", "few"]);
    expect(groups[0]!.rows[0]!.legend).toBe("Beta");
    expect(groups[1]!.rows[0]!.legend).toBe("Alpha");
    expect(groups[2]!.rows[0]!.legend).toBe("Gamma");
  });

  it("derives matchup rows from the cells and mirrors with the same group thresholds", () => {
    const cells = [
      cell("Annie", "Garen", {
        games: 25,
        wins: 18,
        first: record(13, 13),
        second: record(5, 12),
        medianTurns: 8,
      }),
      cell("Annie", "Lux", {
        games: 8,
        wins: 5,
        first: record(4, 4),
        second: record(1, 4),
        medianTurns: 7,
      }),
      cell("Annie", "Annie", { games: 12, wins: 6 }),
    ];
    const ops = matchupRows("Annie", cells);
    expect(ops.map((entry) => entry.opponent)).toEqual(["Garen", "Lux"]);
    expect(ops[0]!.winRate).toBeCloseTo(18 / 25, 12);
    expect(ops[0]!.group).toBe("fav");
    expect(ops[0]!.orderTracked).toBe(true);
    expect(ops[1]!.winRate).toBeNull();
    expect(ops[1]!.group).toBe("few");
    expect(ops[1]!.orderTracked).toBe(true);
  });

  it("picks the most played legends and reads mirror rates only with 20+ games and order", () => {
    const rows = tierRows(
      [
        legend("A", { games: 20, wins: 10, mirrors: 30 }),
        legend("B", { games: 40, wins: 22 }),
        legend("C", { games: 40, wins: 18 }),
      ],
      [],
    );
    expect(topLegends(rows, 2).map((row) => row.legend)).toEqual(["B", "C"]);
    expect(mostPlayedLegend(rows)?.legend).toBe("B");

    expect(
      mirrorFirstWinRate({ legend: "A", matches: 31, first: record(17, 31), medianTurns: 8 }),
    ).toBeCloseTo(17 / 31, 12);
    expect(
      mirrorSecondWinRate({ legend: "A", matches: 31, first: record(17, 31), medianTurns: 8 }),
    ).toBeCloseTo(1 - 17 / 31, 12);
    expect(
      mirrorFirstWinRate({ legend: "A", matches: 19, first: record(10, 19), medianTurns: 8 }),
    ).toBeNull();
    expect(
      mirrorFirstWinRate({ legend: "A", matches: 30, first: record(10, 19), medianTurns: 8 }),
    ).toBeNull();
    expect(findMirror([], "A")).toBeUndefined();
  });

  it("never returns percentages below 20 games in the derived rows", () => {
    const { overview } = makeFewMatchesFixture();
    const rows = tierRows(overview.legends, overview.cells);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.winRate).toBeNull();
      expect(row.group).toBe("few");
    }
    const { overview: old } = makeOldMatchesFixture();
    expect(
      old.legends.every((legend) => legend.first.games === 0 && legend.second.games === 0),
    ).toBe(true);
    expect(tierRows(old.legends, old.cells).every((row) => !row.orderTracked)).toBe(true);
  });
});
