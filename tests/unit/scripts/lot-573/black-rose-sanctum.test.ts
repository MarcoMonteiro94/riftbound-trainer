import { describe, expect, it } from "vitest";
import {
  becomeField,
  defsOf,
  free,
  killSpell,
  makeGame,
  namedIn,
  resolveAll,
  settleWith,
  unitDef,
} from "./helpers";

const sanctum = free("Black Rose Sanctum");
const victim = unitDef("brs-victim", 2);
const defs = defsOf(sanctum, victim, killSpell);

describe("Black Rose Sanctum: the first non-token unit a player controls that dies here, they play a Recruit to their base.", () => {
  it("gives the owner of the first dying unit a Recruit, only once per turn", () => {
    const game = makeGame(
      { p1: { hand: [killSpell.id, killSpell.id] }, p2: { base: [victim.id, victim.id] } },
      defs,
    );
    becomeField(game, 0, "Black Rose Sanctum", "p1");
    const [a, b] = namedIn(game, "p2", "base", victim.id);
    game.edit((draft) => {
      draft.players.p2.base = [];
      draft.battlefields[0]!.units.push(a!, b!);
    });
    game.play(killSpell.id);
    settleWith(game, (options) => [options[0]!]);
    resolveAll(game);
    expect(game.state.players.p2.base).toHaveLength(1);
    game.play(killSpell.id);
    settleWith(game, (options) => [options[0]!]);
    resolveAll(game);
    expect(game.state.players.p2.base).toHaveLength(1);
  });
});
