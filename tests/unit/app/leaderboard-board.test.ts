import { describe, expect, it } from "vitest";
import type { LeaderboardEntry } from "@/lib/leaderboard";
import { boardFor, findMyIndex, layoutBoard } from "@/app/leaderboard/leaderboard-board";

const entry = (
  displayName: string,
  rating: number,
  rank: number,
  overrides: Partial<LeaderboardEntry> = {},
): LeaderboardEntry => ({
  rank,
  displayName,
  rating,
  peakRating: rating,
  games: 12,
  wins: 8,
  losses: 4,
  legend: null,
  lastMatchAt: null,
  ...overrides,
});

const IRELIA = "Irelia - Blade Dancer";
const SETT = "Sett - The Boss";

const ENTRIES = [
  entry("mirella.deck", 2141, 1, { legend: IRELIA }),
  entry("tideturner_77", 2087, 2, { legend: SETT }),
  entry("Hexgate Ana", 2012, 3, { legend: IRELIA }),
  entry("okafor", 2012, 3, { legend: SETT }),
  entry("runas_do_leo", 1990, 5, { legend: IRELIA }),
];

const names = (rows: readonly { entry: LeaderboardEntry }[]) =>
  rows.map((row) => row.entry.displayName);
const positions = (rows: readonly { position: number }[]) => rows.map((row) => row.position);

describe("leaderboard board (#1300)", () => {
  it("keeps the real positions, ties included, without filters", () => {
    const board = boardFor(ENTRIES, { legend: "", search: "" });
    expect(positions(board)).toEqual([1, 2, 3, 3, 5]);
    expect(board.map((row) => row.id)).toEqual([0, 1, 2, 3, 4]);
  });

  it("re-ranks inside the Legend when it filters, keeping ties", () => {
    const board = boardFor([...ENTRIES, entry("BaronTax", 1990, 5, { legend: IRELIA })], {
      legend: "irelia-blade-dancer",
      search: "",
    });
    expect(names(board)).toEqual(["mirella.deck", "Hexgate Ana", "runas_do_leo", "BaronTax"]);
    expect(positions(board)).toEqual([1, 2, 3, 3]);
  });

  it("searches by name without renumbering anyone", () => {
    const board = boardFor(ENTRIES, { legend: "", search: "  HEXGATE " });
    expect(names(board)).toEqual(["Hexgate Ana"]);
    expect(positions(board)).toEqual([3]);
    expect(board[0]?.id).toBe(2);
  });

  it("searches inside the Legend filter keeping the Legend position", () => {
    const board = boardFor(ENTRIES, { legend: "irelia-blade-dancer", search: "runas" });
    expect(positions(board)).toEqual([3]);
  });
});

const crowd = (count: number) =>
  Array.from({ length: count }, (_, index) => entry(`p${index + 1}`, 3000 - index, index + 1));
const layout = (entries: readonly LeaderboardEntry[], me: LeaderboardEntry | null, search = "") =>
  layoutBoard(entries, { me, ahead: null, legend: "", search });
const rowNames = (rows: readonly ({ entry: LeaderboardEntry } | "gap")[]) =>
  rows.map((row) => (row === "gap" ? "gap" : row.entry.displayName));

describe("leaderboard layout (#1300)", () => {
  it("puts the top three on the podium and the 4th to the 100th in the list", () => {
    const { podium, rows, total } = layout(crowd(120), null);
    expect(podium?.map((slot) => slot?.entry.displayName)).toEqual(["p1", "p2", "p3"]);
    expect(rows).toHaveLength(97);
    expect(rowNames(rows).at(0)).toBe("p4");
    expect(rowNames(rows).at(-1)).toBe("p100");
    expect(total).toBe(120);
  });

  it("leaves open spots when there are fewer than three players", () => {
    const { podium, rows } = layout(crowd(2), null);
    expect(podium?.map((slot) => slot?.entry.displayName ?? null)).toEqual(["p1", "p2", null]);
    expect(rows).toEqual([]);
  });

  it("appends your row after a gap when you are outside the top 100", () => {
    const entries = crowd(120);
    const { rows, mineId } = layout(entries, entries[110]!);
    expect(rowNames(rows).slice(-3)).toEqual(["p100", "gap", "p111"]);
    expect(mineId).toBe(110);
  });

  it("appends your row when you are past what the API returned", () => {
    const me = entry("far.away", 900, 777);
    const { rows, mineId } = layout(crowd(120), me);
    const last = rows.at(-1);
    expect(last).not.toBe("gap");
    expect(last === "gap" ? null : last?.position).toBe(777);
    expect(rowNames(rows).at(-1)).toBe("far.away");
    expect(last === "gap" ? null : last?.id).toBe(mineId);
  });

  it("does not repeat your row when you are inside the top 100", () => {
    const entries = crowd(120);
    const { rows } = layout(entries, entries[40]!);
    expect(rows).toHaveLength(97);
    expect(rows).not.toContain("gap");
  });

  it("drops the podium while searching and lists every match", () => {
    const { podium, rows } = layout(crowd(120), null, "p1");
    expect(podium).toBeNull();
    // p1, p10-p19, p100-p120.
    expect(rows).toHaveLength(32);
    expect(rowNames(rows).at(0)).toBe("p1");
    expect(rowNames(rows).at(-1)).toBe("p120");
  });

  it("finds your row between identical twins by who is right ahead", () => {
    const twin = entry("Player", 1500, 2);
    const leader = entry("leader", 1600, 1);
    const entries = [leader, { ...twin }, { ...twin }];
    expect(findMyIndex(entries, twin, leader)).toBe(1);
    expect(findMyIndex(entries, twin, twin)).toBe(2);
    expect(findMyIndex(entries, entry("nobody", 1, 9), null)).toBeNull();
    expect(findMyIndex(entries, null, null)).toBeNull();
    expect(findMyIndex([leader], leader, null)).toBe(0);
  });
});
