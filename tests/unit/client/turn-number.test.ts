import { describe, expect, it } from "vitest";
import type { GameEvent, GameState } from "@/lib/sim/engine";
import { playerTurnNumber, playerTurnNumbers } from "@/lib/sim/client/turn-number";

const started = (number: number, turnPlayer: "p1" | "p2"): GameEvent => ({
  kind: "turnStarted",
  number,
  turnPlayer,
});
const turn = (number: number, turnPlayer: "p1" | "p2", p1: number, p2: number) =>
  ({ number, turnPlayer, turnsStarted: { p1, p2 } }) as GameState["turn"];

describe("the turn number the player reads (#773)", () => {
  it("is the Turn Player's own count, not the global one", () => {
    expect(playerTurnNumber(turn(8, "p2", 4, 4))).toBe(4);
    expect(playerTurnNumber(turn(7, "p1", 4, 3))).toBe(4);
  });

  it("numbers each turnStarted by its seat, counting back from the state after them", () => {
    const events = [started(7, "p1"), started(8, "p2")];
    const numbers = playerTurnNumbers(events, turn(8, "p2", 4, 4));
    expect(events.map((event) => numbers.get(event))).toEqual([4, 4]);
  });

  it("counts several turns of one seat in one batch", () => {
    const events = [started(6, "p2"), started(7, "p1"), started(8, "p2")];
    const numbers = playerTurnNumbers(events, turn(8, "p2", 4, 4));
    expect(events.map((event) => numbers.get(event))).toEqual([3, 4, 4]);
  });

  it("falls back to the global number without turnsStarted", () => {
    const events = [started(8, "p2")];
    const partial = { number: 8, turnPlayer: "p2" } as GameState["turn"];
    expect(playerTurnNumbers(events, partial).get(events[0]!)).toBe(8);
  });
});
