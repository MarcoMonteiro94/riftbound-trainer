import { describe, expect, it } from "vitest";
import { defsOf, driveWith, free, makeGame, namedIn, unitDef } from "./helpers";

const roar = free("Primordial Roar");
const showy = unitDef("roar-showy", 4);
const victim = unitDef("roar-victim", 6);
const defs = defsOf(roar, showy, victim);

function cast(show: boolean) {
  const game = makeGame({ p1: { hand: [roar.id, showy.id] }, p2: { base: [victim.id] } }, defs);
  const [target] = namedIn(game, "p2", "base", victim.id);
  const [shown] = namedIn(game, "p1", "hand", showy.id);
  game.play(roar.id);
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return show;
    const options = decision.options as readonly string[];
    return [options.includes(shown!) ? shown! : target!];
  });
  return { game, target: target! };
}

describe("Primordial Roar: [Show Off] a unit. If you showed off, deal damage equal to its Might to a unit.", () => {
  it("deals the shown unit's Might as damage to the chosen unit", () => {
    const { game, target } = cast(true);
    expect(game.state.cards[target]!.damage).toBe(4);
  });

  it("does nothing without showing a unit off", () => {
    const { game, target } = cast(false);
    expect(game.state.cards[target]!.damage).toBe(0);
  });
});
