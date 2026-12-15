import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const concentrate = def("Concentrate");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(concentrate, sergeant, poro);

describe("Concentrate: Draw 2. [Level 6][>] This costs 2 less. [Level 11][>] This costs 4 less instead.", () => {
  it("is registered with Level 6 and Level 11 cost reductions and draws 2", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Concentrate")).toBe(true);
    expect(CARD_SCRIPTS["Concentrate"]!.keywords).toHaveLength(2);
    expect(CARD_SCRIPTS["Concentrate"]!.effect).toEqual({ kind: "draw", amount: 2 });
  });

  it("draws 2 and pays 5, 3 at 6 XP and 1 at 11 XP", () => {
    const run = (xp: number, energy: number) => {
      const game = makeGame(
        {
          p1: {
            hand: [concentrate.id],
            mainDeck: [sergeant.id, poro.id, sergeant.id, poro.id],
          },
        },
        defs,
      );
      game.edit((draft) => {
        draft.players.p1.xp = xp;
        draft.runePools.p1.energy = energy;
      });
      game.play(concentrate.id);
      resolveAll(game);
      return { drawn: game.state.players.p1.hand.length, energy: game.state.runePools.p1.energy };
    };
    expect(run(0, 5)).toEqual({ drawn: 2, energy: 0 });
    expect(run(6, 3)).toEqual({ drawn: 2, energy: 0 });
    expect(run(11, 1)).toEqual({ drawn: 2, energy: 0 });
  });

  it("is rejected when the discounted cost cannot be paid", () => {
    const level6 = makeGame(
      { p1: { hand: [concentrate.id], mainDeck: [sergeant.id, poro.id] } },
      defs,
    );
    level6.edit((draft) => {
      draft.players.p1.xp = 6;
      draft.runePools.p1.energy = 2;
    });
    expect(rejectionOf(() => level6.play(concentrate.id)).code).toBe("cannot_pay_cost");

    const level11 = makeGame(
      { p1: { hand: [concentrate.id], mainDeck: [sergeant.id, poro.id] } },
      defs,
    );
    level11.edit((draft) => {
      draft.players.p1.xp = 11;
    });
    expect(rejectionOf(() => level11.play(concentrate.id)).code).toBe("cannot_pay_cost");
    expect(namedIn(level11, "p1", "hand", concentrate.id)).toHaveLength(1);
  });
});
