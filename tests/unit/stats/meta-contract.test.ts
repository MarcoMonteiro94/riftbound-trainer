import { describe, expect, it } from "vitest";
import {
  metaCardSchema,
  metaCellSchema,
  metaLegendDetailSchema,
  metaOverviewSchema,
  type MetaLegendDetail,
  type MetaOverview,
} from "@/lib/stats/meta-contract";
import { isCatalogLegend } from "@/lib/stats/meta";

const OVERVIEW: MetaOverview = {
  period: "season",
  season: "2026-12",
  mode: "ranked",
  periodLabel: "December 2026 (UTC)",
  updatedAt: "2027-01-01T00:00:00.000Z",
  matches: 2,
  players: 3,
  legends: [
    {
      legend: "Annie - Dark Child",
      games: 2,
      wins: 1,
      mirrors: 0,
      players: 2,
      first: { games: 1, wins: 1 },
      second: { games: 1, wins: 0 },
      medianTurns: 4.5,
    },
  ],
  cells: [
    {
      legend: "Annie - Dark Child",
      opponent: "Garen - Might of Demacia",
      games: 2,
      wins: 1,
      first: { games: 1, wins: 1 },
      second: { games: 1, wins: 0 },
      medianTurns: 4.5,
    },
  ],
  mirrors: [
    {
      legend: "Annie - Dark Child",
      matches: 1,
      first: { games: 1, wins: 0 },
      medianTurns: 3,
    },
  ],
};

const DETAIL: MetaLegendDetail = {
  period: "all",
  season: null,
  mode: "all",
  periodLabel: "All time (UTC)",
  updatedAt: "2027-01-01T00:00:00.000Z",
  legend: "Annie - Dark Child",
  lists: 2,
  cards: [
    {
      card: "Pouty Poro",
      lists: 2,
      copies: [0, 0, 2],
      totalCopies: 7,
    },
  ],
  battlefields: [{ card: "Void Gate", lists: 2 }],
  hands: {
    tracked: 2,
    keptAll: 1,
    cards: [{ card: "Pouty Poro", opening: 2, returned: 1, kept: 1 }],
  },
  popularDecks: [
    {
      champion: "Annie - Fiery",
      players: 3,
      games: 5,
      wins: 3,
      main: [{ card: "Pouty Poro", copies: 3 }],
      runes: [{ card: "Fury Rune", copies: 6 }],
      battlefields: [{ card: "Void Gate", copies: 1 }],
    },
  ],
};

describe("meta stats contract (#1289)", () => {
  it("accepts complete overview and legend detail payloads", () => {
    expect(metaOverviewSchema.parse(OVERVIEW)).toEqual(OVERVIEW);
    expect(metaLegendDetailSchema.parse(DETAIL)).toEqual(DETAIL);
    expect(metaCellSchema.parse(OVERVIEW.cells[0])).toEqual(OVERVIEW.cells[0]);
  });

  it("rejects negative counts, non-integer counts and malformed copies", () => {
    expect(() => metaOverviewSchema.parse({ ...OVERVIEW, matches: -1 })).toThrow();
    expect(() => metaOverviewSchema.parse({ ...OVERVIEW, players: 1.5 })).toThrow();
    expect(() =>
      metaOverviewSchema.parse({
        ...OVERVIEW,
        cells: [{ ...OVERVIEW.cells[0]!, wins: 3 }],
      }),
    ).not.toThrow();
    expect(() =>
      metaLegendDetailSchema.parse({
        ...DETAIL,
        cards: [{ ...DETAIL.cards[0]!, copies: [1, 2] }],
      }),
    ).toThrow();
    expect(() =>
      metaLegendDetailSchema.parse({
        ...DETAIL,
        popularDecks: [{ ...DETAIL.popularDecks[0]!, players: 2 }],
      }),
    ).toThrow();
    expect(() =>
      metaCardSchema.parse({ card: "", lists: 0, copies: [0, 0, 0], totalCopies: 0 }),
    ).toThrow();
  });

  it("recognizes legends from the card catalog only", () => {
    expect(isCatalogLegend("Annie - Dark Child")).toBe(true);
    expect(isCatalogLegend("Garen - Might of Demacia")).toBe(true);
    expect(isCatalogLegend("Not A Real Legend")).toBe(false);
    expect(isCatalogLegend("")).toBe(false);
  });
});
