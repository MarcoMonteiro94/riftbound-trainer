import { describe, expect, it } from "vitest";
import {
  defsOf,
  driveAuto,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  setPool,
  unitDef,
} from "./helpers";

const ekko = free("Ekko - Boy Who Shattered Time");
const pricey = unitDef("ekko-pricey", 3, { energyCost: 2 });
const defs = defsOf(ekko, pricey);

function stage(empowered: boolean) {
  const game = makeGame({ p1: { legend: ekko.id, hand: [pricey.id, pricey.id] } }, defs);
  const [legend] = namedIn(game, "p1", "legendZone", ekko.id);
  game.edit((draft) => {
    draft.cards[legend!]!.empowered = empowered;
  });
  setPool(game, 0);
  return { game, legend: legend! };
}

const activate = (game: ReturnType<typeof makeGame>, id: string) =>
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: id,
    abilityId: "disempowerNextUnit",
  });

describe("Ekko - Boy Who Shattered Time: disempower me, [E]: the next unit costs [2][A] less and is killed at end of turn.", () => {
  it("cannot be activated while not empowered", () => {
    const { game, legend } = stage(false);
    expect(rejectionOf(() => activate(game, legend)).code).toBe("cannot_pay_cost");
  });

  it("disempowers and exhausts Ekko, then the next unit is free", () => {
    const { game, legend } = stage(true);
    expect(rejectionOf(() => game.play(pricey.id)).code).toBeDefined();
    activate(game, legend);
    resolveAll(game);
    expect(game.state.cards[legend]!.empowered).toBeFalsy();
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    game.play(pricey.id);
    driveAuto(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", pricey.id)).toHaveLength(1);
  });

  it("discounts only the next unit", () => {
    const { game, legend } = stage(true);
    activate(game, legend);
    resolveAll(game);
    game.play(pricey.id);
    driveAuto(game);
    resolveAll(game);
    expect(rejectionOf(() => game.play(pricey.id)).code).toBeDefined();
  });

  it("kills that unit at the end of the turn", () => {
    const { game, legend } = stage(true);
    activate(game, legend);
    resolveAll(game);
    game.play(pricey.id);
    driveAuto(game);
    resolveAll(game);
    game.apply({ type: "endTurn", seat: "p1" } as never);
    driveAuto(game);
    expect(namedIn(game, "p1", "base", pricey.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", pricey.id)).toHaveLength(1);
  });
});
