import { describe, expect, it } from "vitest";
import { defsOf, driveWith, free, makeGame, namedIn, unitDef, gearDef } from "./helpers";
import { mightOf } from "../lot-336/helpers";

const spirit = free("Spirit of the Forge");
const gear = gearDef("forge-gear", 3);
const defs = defsOf(spirit, gear);

function play(pay: boolean) {
  const game = makeGame({ p1: { hand: [spirit.id], base: [gear.id] } }, defs);
  const [g] = namedIn(game, "p1", "base", gear.id);
  game.play(spirit.id);
  driveWith(game, (decision) => (decision.kind === "yesNo" ? pay : [g!]));
  const [id] = namedIn(game, "p1", "base", spirit.id);
  return { game, id: id!, gearId: g! };
}

describe("Spirit of the Forge: you may return a friendly gear as an additional cost to play me. If you do, ready me and give me +[Might] equal to its Energy cost this turn.", () => {
  it("returns the gear, enters ready and gets Might equal to the gear's Energy cost", () => {
    const { game, id } = play(true);
    expect(namedIn(game, "p1", "hand", gear.id)).toHaveLength(1);
    expect(game.state.cards[id]!.exhausted).toBe(false);
    expect(mightOf(game, id)).toBe(unitMight() + 3);
  });

  it("without paying, the gear stays and I get no bonus", () => {
    const { game, id } = play(false);
    expect(namedIn(game, "p1", "base", gear.id)).toHaveLength(1);
    expect(mightOf(game, id)).toBe(unitMight());
  });
});

function unitMight() {
  return defs[spirit.id]!.might ?? 0;
}
