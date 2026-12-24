import { describe, expect, it } from "vitest";
import {
  formatTimeLeft,
  gameLabel,
  sideboardRows,
  stripCells,
  type SeriesGame,
} from "@/app/practice/series/model";
import { draftOf, moveCard } from "@/lib/sim/client/sideboard-draft";
import type { DeckList } from "@/lib/sim/cards";

const won: SeriesGame = { outcome: "won", points: { you: 8, opponent: 5 } };
const lost: SeriesGame = { outcome: "lost" };
const draw: SeriesGame = { outcome: "draw", points: { you: 7, opponent: 7 } };

describe("gameLabel (#1488)", () => {
  it("counts up to 3 and drops the total once draws push past it", () => {
    expect(gameLabel(2)).toBe("Game 2 of 3");
    expect(gameLabel(4)).toBe("Game 4");
  });
});

describe("stripCells (#1488)", () => {
  const texts = (games: SeriesGame[], wins: { you: number; opponent: number }) =>
    stripCells(games, wins).map((cell) => `${cell.game}:${cell.text}:${cell.tone}`);

  it("shows the game played, the next one and the decider", () => {
    expect(texts([won], { you: 1, opponent: 0 })).toEqual([
      "1:Won 8–5:won",
      "2:Next:next",
      "3:If needed:later",
    ]);
  });

  it("has no score to show for a game without points", () => {
    expect(texts([lost], { you: 0, opponent: 1 })[0]).toBe("1:Lost:lost");
  });

  it("leaves out a 0–0, the score of a game conceded before any point", () => {
    const conceded: SeriesGame = { outcome: "won", points: { you: 0, opponent: 0 } };
    expect(texts([conceded], { you: 1, opponent: 0 })[0]).toBe("1:Won:won");
  });

  it("still needs two more games after a draw with nobody ahead", () => {
    expect(texts([draw], { you: 0, opponent: 0 })).toEqual([
      "1:Draw:draw",
      "2:Next:next",
      "3:Next:later",
    ]);
  });

  it("keeps three cells when draws make the series longer", () => {
    expect(texts([draw, draw, won], { you: 1, opponent: 0 })).toEqual([
      "2:Draw:draw",
      "3:Won 8–5:won",
      "4:Next:next",
    ]);
  });
});

describe("formatTimeLeft (#1488)", () => {
  it("writes minutes and seconds", () => {
    expect(formatTimeLeft(161)).toBe("2:41");
    expect(formatTimeLeft(5)).toBe("0:05");
    expect(formatTimeLeft(0)).toBe("0:00");
  });
});

describe("sideboardRows (#1488)", () => {
  const list: DeckList = {
    legend: "Annie - Dark Child",
    champion: "Annie - Fiery",
    mainDeck: [
      { name: "Flash", count: 2 },
      { name: "Incinerate", count: 3 },
      { name: "Annie - Fiery", count: 1 },
    ],
    runes: [],
    battlefields: [],
    sideboard: [{ name: "Abandon", count: 1 }],
  };
  const names = (rows: ReturnType<typeof sideboardRows>) => rows.map((row) => row.name);

  it("orders units, then spells, then gear, by Energy and name", () => {
    const rows = sideboardRows(list, draftOf(list), "main");
    expect(names(rows)[0]).toBe("Annie - Fiery");
    expect(rows[0]).toMatchObject({ count: 1, delta: 0 });
    expect(rows.map((row) => row.type)).toEqual(["unit", "spell", "spell"]);
  });

  it("keeps a row that reached zero and shows what changed", () => {
    const draft = moveCard(draftOf(list), "Abandon", "sideboard");
    expect(sideboardRows(list, draft, "sideboard")).toMatchObject([
      { name: "Abandon", count: 0, delta: -1 },
    ]);
    expect(sideboardRows(list, draft, "main").find((row) => row.name === "Abandon")).toMatchObject({
      count: 1,
      delta: 1,
    });
  });
});
