import { describe, expect, it } from "vitest";
import {
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  unitDef,
} from "../lot-351/helpers";

const stake = free("Rakelstake");
const sergeant = free("Vanguard Sergeant");
const grunt = unitDef("rake-grunt", 1);
const gust = free("Gust");
const defs = defsOf(stake, sergeant, grunt, gust);

describe("Rakelstake: the first time each player plays a unit or gear here each turn, they Predict.", () => {
  it("predicts on the first unit played here and not on the second", () => {
    const game = makeGame(
      {
        p1: {
          base: [sergeant.id],
          hand: [grunt.id, grunt.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
      },
      defs,
    );
    becomeField(game, 0, "Rakelstake", "p1");
    const [anchor] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p1", [anchor!]);
    const here = { kind: "battlefield", id: game.state.battlefields[0]!.card } as const;

    game.play(grunt.id, { location: here });
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([]);
    resolveAll(game);

    game.play(grunt.id, { location: here });
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  });
});
