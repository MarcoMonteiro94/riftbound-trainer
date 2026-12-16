import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, defsOf, free, makeGame, resolveAll, settle, type Game } from "./helpers";

const arena = free("The Arena's Greatest");
const gust = free("Gust");
const defs = defsOf(arena, gust);

function staged() {
  const game = makeGame(
    {
      p1: { mainDeck: Array<string>(8).fill(gust.id) },
      p2: { mainDeck: Array<string>(8).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "The Arena's Greatest", null);
  return game;
}

function finishTurn(game: Game, seat: "p1" | "p2") {
  game.apply({ type: "endTurn", seat });
  settle(game);
  resolveAll(game);
}

describe("The Arena's Greatest: At the start of each player's first Beginning Phase, that player gains 1 point.", () => {
  it("is registered with the phaseStarted beginning trigger, eventPlayerTurn 1 and eventPlayer actor", () => {
    expect(CARD_SCRIPTS["The Arena's Greatest"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      actor: "eventPlayer",
      trigger: { event: "phaseStarted", phase: "beginning" },
      effect: {
        kind: "if",
        condition: { kind: "eventPlayerTurn", compare: { op: "eq", value: 1 } },
        then: { kind: "gainPoint", amount: 1 },
      },
    });
  });

  it("gives 1 point at each player's first Beginning Phase and nothing on later turns", () => {
    const game = staged();
    finishTurn(game, "p1");
    expect(game.state.players.p1.points).toBe(0);
    expect(game.state.players.p2.points).toBe(1);
    finishTurn(game, "p2");
    expect(game.state.players.p1.points).toBe(0);
    expect(game.state.players.p2.points).toBe(1);
    finishTurn(game, "p1");
    expect(game.state.players.p1.points).toBe(0);
    expect(game.state.players.p2.points).toBe(1);
  });

  it("gives p1 1 point at p1's first Beginning Phase when it is the next first turn", () => {
    const game = staged();
    game.edit((draft) => {
      draft.turn.turnsStarted.p1 = 0;
      draft.turn.turnsStarted.p2 = 1;
    });
    finishTurn(game, "p1");
    finishTurn(game, "p2");
    expect(game.state.players.p1.points).toBe(1);
    expect(game.state.players.p2.points).toBe(0);
  });
});
