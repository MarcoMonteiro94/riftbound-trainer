import { describe, expect, it } from "vitest";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settleWith,
  unitDef,
} from "../lot-351/helpers";

const encore = free("Encore");
const enemy = unitDef("encore-enemy", 2);
const defs = defsOf(encore, enemy);

describe("Encore: choose two modes.", () => {
  it("deals 2 to a unit and plays two Recruit tokens", () => {
    const game = makeGame({ p1: { hand: [encore.id] }, p2: { base: [enemy.id] } }, defs);
    game.play(encore.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode" });
    game.decide(["0", "1"]);
    settleWith(game, (options) => [options[0]!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", enemy.id)).toHaveLength(1);
    expect(game.state.players.p1.base).toHaveLength(2);
  });
});
