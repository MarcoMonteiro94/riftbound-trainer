import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, setPool } from "./helpers";

const monch = def("Monch");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(monch, sergeant);

function stage(stunned: boolean, energy: number) {
  const game = makeGame({ p1: { hand: [monch.id] }, p2: { base: [sergeant.id] } }, defs);
  const [enemy] = namedIn(game, "p2", "base", sergeant.id);
  if (stunned) {
    game.edit((draft) => {
      draft.cards[enemy!]!.stunned = true;
    });
  }
  setPool(game, energy);
  return { game, enemy: enemy! };
}

describe("Monch: If an opponent controls a stunned unit, I cost [2] less and enter ready.", () => {
  it("is registered with the conditional discount and entrance replacement", () => {
    expect(CARD_SCRIPTS["Monch"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [{ affects: "self", op: { kind: "modifyCost", discount: { amount: 2 } } }],
      },
      {
        kind: "replacement",
        event: "enterBoard",
        filter: { self: true },
        replaceWith: [{ kind: "modifyEntry", exhausted: false }],
      },
    ]);
  });

  it("costs [2] less and enters ready while an opponent controls a stunned unit", () => {
    const { game } = stage(true, 4);
    game.play(monch.id);
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", monch.id);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[played!]!.exhausted).toBe(false);
  });

  it("costs full price and enters exhausted without a stunned enemy unit", () => {
    const { game } = stage(false, 4);
    expect(rejectionOf(() => game.play(monch.id)).code).toBe("cannot_pay_cost");
    setPool(game, 6);
    game.play(monch.id);
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", monch.id);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[played!]!.exhausted).toBe(true);
  });
});
