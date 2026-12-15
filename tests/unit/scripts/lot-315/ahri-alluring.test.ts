import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  baseOf,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const ahri = free("Ahri - Alluring");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(ahri, sergeant, gust);

function beginNextTurn(game: Game) {
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
}

describe("Ahri - Alluring: When I hold, you score 1 point.", () => {
  it("is registered with the hold trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ahri - Alluring")).toBe(true);
    expect(CARD_SCRIPTS["Ahri - Alluring"]!.abilities).toHaveLength(1);
  });

  it("scores 1 extra point when it holds a battlefield", () => {
    const game = makeGame(
      {
        p1: { base: [ahri.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", ahri.id);
    placeAt(game, 0, "p1", [unit!]);
    beginNextTurn(game);
    resolveAll(game);
    expect(game.state.battlefields[0]!.controller).toBe("p1");
    // 1 point for the Hold itself and 1 more from Ahri.
    expect(game.state.players.p1.points).toBe(2);
  });

  it("does not score when Ahri is not at the battlefield that is held", () => {
    const game = makeGame(
      {
        p1: { base: [ahri.id, sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [garen] = baseOf(game, "p1").filter((id) => game.state.cards[id]!.defId === sergeant.id);
    placeAt(game, 0, "p1", [garen!]);
    beginNextTurn(game);
    resolveAll(game);
    expect(game.state.players.p1.points).toBe(1);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: { base: [ahri.id], mainDeck: Array<string>(4).fill(gust.id) },
          p2: { mainDeck: Array<string>(4).fill(gust.id) },
        },
        defs,
      );
      const [unit] = namedIn(game, "p1", "base", ahri.id);
      placeAt(game, 0, "p1", [unit!]);
      beginNextTurn(game);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
