import { describe, expect, it } from "vitest";
import { defsOf, driveWith, free, makeGame, namedIn, unitDef } from "./helpers";
import { mightOf } from "../lot-336/helpers";

const herd = free("Elnuk Herd");
const ally = unitDef("herd-ally", 2);
const defs = defsOf(herd, ally);

describe("Elnuk Herd: When you play me, give a friendly unit +3 [Might] this turn. If I was played from facedown, recycle me. [Hidden]", () => {
  it("played from hand it buffs the chosen unit and stays", () => {
    const game = makeGame({ p1: { hand: [herd.id], base: [ally.id] } }, defs);
    const [target] = namedIn(game, "p1", "base", ally.id);
    game.play(herd.id);
    driveWith(game, (decision) => [target!]);
    expect(mightOf(game, target!)).toBe(5);
    expect(namedIn(game, "p1", "base", herd.id)).toHaveLength(1);
  });
});
