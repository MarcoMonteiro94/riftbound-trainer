import { describe, expect, it } from "vitest";
import { turnHeading, turnSide, matchStatus } from "@/app/practice/match-table";
import { playerTurnNumber } from "@/lib/sim/client/turn-number";
import { lineIcon } from "@/app/practice/turn-log";
import type { GameState, TurnPhase } from "@/lib/sim/engine";

function view(phase: TurnPhase, turnPlayer: "p1" | "p2", finished = false): GameState {
  return {
    status: finished ? { kind: "finished", winner: "p2", reason: "concede" } : { kind: "playing" },
    turn: { phase, number: 5, turnPlayer },
  } as unknown as GameState;
}

describe("side panel turn block (#503)", () => {
  it("names the turn, whose it is and the phase", () => {
    expect(turnHeading(view("main", "p1"), "p1")).toEqual({
      title: "Turn 5",
      detail: "Your turn · Main phase",
    });
    expect(turnHeading(view("beginning", "p2"), "p1")).toEqual({
      title: "Turn 5",
      detail: "Opponent's turn · Beginning phase",
    });
  });

  it("counts the turn of the player whose turn it is, not the global counter (#759)", () => {
    const state = view("main", "p2");
    (state.turn as { turnsStarted?: unknown }).turnsStarted = { p1: 9, p2: 9 };
    (state.turn as { number: number }).number = 18;
    expect(playerTurnNumber(state.turn)).toBe(9);
    expect(turnHeading(state, "p1").title).toBe("Turn 9");
    expect(matchStatus(state, "p1")).toContain("Turn 9");
  });

  it("names the other seat Bot in a bot match (#759)", () => {
    expect(turnHeading(view("main", "p2"), "p1", "Bot").detail).toBe("Bot's turn · Main phase");
    expect(matchStatus(view("main", "p2"), "p1", false, "Bot")).toContain("Bot's turn");
  });

  it("shows setup and game over instead of a turn", () => {
    expect(turnHeading(view("mulligan", "p1"), "p1").title).toBe("Mulligan");
    expect(turnHeading(view("ready", "p1"), "p1").title).toBe("Ready to start");
    expect(turnHeading(view("main", "p1", true), "p1")).toEqual({
      title: "Game over",
      detail: "Match complete",
    });
  });

  it("colours the bar for the viewer's turn, the opponent's turn or neither", () => {
    expect(turnSide(view("main", "p1"), "p1")).toBe("self");
    expect(turnSide(view("main", "p2"), "p1")).toBe("other");
    expect(turnSide(view("mulligan", "p1"), "p1")).toBeNull();
    expect(turnSide(view("ready", "p2"), "p1")).toBeNull();
    expect(turnSide(view("main", "p1", true), "p1")).toBeNull();
  });
});

describe("log line icons (#503)", () => {
  it("maps event kinds to a glyph and falls back to a dot", () => {
    expect(lineIcon("cardPlayed")).toBe("play");
    expect(lineIcon("cardsDrawn")).toBe("draw");
    expect(lineIcon("damageDealt")).toBe("combat");
    expect(lineIcon("pointsGained")).toBe("score");
    expect(lineIcon("runeActivated")).toBe("rune");
    expect(lineIcon("unitMoved")).toBe("move");
    expect(lineIcon("turnStarted")).toBe("turn");
  });

  it("treats every combat and showdown event as combat", () => {
    for (const kind of ["combatStarted", "combatEnded", "showdownStarted"] as const) {
      expect(lineIcon(kind)).toBe("combat");
    }
  });
});
