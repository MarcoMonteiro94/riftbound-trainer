import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { cast, defsOf, free, makeGame, namedIn } from "./helpers";

const warp = free("Time Warp");
const gust = free("Gust");
const defs = defsOf(warp, gust);

describe("Time Warp: Take a turn after this one. Banish this.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Time Warp")).toBe(true);
  });

  it("queues an extra turn for its controller and banishes itself instead of going to the trash", () => {
    const game = makeGame(
      { p1: { hand: [warp.id], mainDeck: [gust.id, gust.id] }, p2: { mainDeck: [gust.id] } },
      defs,
    );
    cast(game, warp.id);
    expect(game.state.turn.extraTurns).toEqual(["p1"]);
    expect(namedIn(game, "p1", "banishment", warp.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", warp.id)).toHaveLength(0);
  });

  it("actually plays the extra turn after the current one and then gives the turn to the opponent", () => {
    const game = makeGame(
      {
        p1: { hand: [warp.id], mainDeck: Array<string>(5).fill(gust.id) },
        p2: { mainDeck: Array<string>(5).fill(gust.id) },
      },
      defs,
    );
    cast(game, warp.id);
    const endTurn = () => {
      game.apply({ type: "endTurn", seat: game.state.turn.turnPlayer });
      for (let guard = 0; guard < 20 && game.state.chain.items.length > 0; guard++) {
        game.apply({ type: "passPriority", seat: game.state.chain.priority! });
      }
    };
    expect(game.state.turn.number).toBe(1);
    endTurn();
    expect(game.state.turn).toMatchObject({ number: 2, turnPlayer: "p1" });
    endTurn();
    expect(game.state.turn).toMatchObject({ number: 3, turnPlayer: "p2" });
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [warp.id] }, p2: { mainDeck: [gust.id] } }, defs);
      cast(game, warp.id);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
