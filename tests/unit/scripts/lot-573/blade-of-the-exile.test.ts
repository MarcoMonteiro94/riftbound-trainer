import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const blade = free("Blade of the Exile");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(blade, sergeant);

function staged() {
  const game = makeGame({ p1: { hand: [blade.id], base: [sergeant.id, sergeant.id] } }, defs);
  game.play(blade.id);
  const [gear] = namedIn(game, "p1", "base", blade.id);
  const [unit, other] = namedIn(game, "p1", "base", sergeant.id);
  return { game, gear: gear!, unit: unit!, other: other! };
}

const equip = (game: ReturnType<typeof staged>["game"], gear: string, costChoice: number) =>
  game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "kw:equip:0",
    costChoice,
  } as never);

describe("Blade of the Exile: [Equip] – [A] or exhaust a friendly unit.", () => {
  it("equips for one power of any domain", () => {
    const { game, gear, unit } = staged();
    game.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    equip(game, gear, 0);
    if (game.state.pendingDecision !== null) game.decide([unit]);
    resolveAll(game);
    expect(game.state.cards[gear]!.attachedTo).toBe(unit);
  });

  it("equips by exhausting a friendly unit instead, with no power", () => {
    const { game, gear, unit } = staged();
    equip(game, gear, 1);
    for (let i = 0; i < 4 && game.state.pendingDecision !== null; i++) {
      game.decide([unit]);
    }
    resolveAll(game);
    expect(game.state.cards[gear]!.attachedTo).toBeDefined();
    expect(
      namedIn(game, "p1", "base", sergeant.id).some((id) => game.state.cards[id]!.exhausted),
    ).toBe(true);
  });

  it("rejects the equip with neither power nor a unit to exhaust", () => {
    const game = makeGame({ p1: { hand: [blade.id] } }, defs);
    game.play(blade.id);
    const [gear] = namedIn(game, "p1", "base", blade.id);
    expect(rejectionOf(() => equip(game, gear!, 0)).code).toBeDefined();
  });
});
