import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, setPool } from "./helpers";

const alpha = def("Alpha Strike");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(alpha, sergeant, poro);

describe("Alpha Strike: [Action]. A friendly unit deals its Might split among enemy units at battlefields; 1 XP per kill.", () => {
  it("is registered with the choose, split, deal and XP-per-kill steps", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Alpha Strike")).toBe(true);
    expect(CARD_SCRIPTS["Alpha Strike"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", controller: "friendly" }, bind: "unit" },
        {
          kind: "split",
          filter: { type: "unit", controller: "enemy", location: "battlefield" },
          total: { mightOf: { bound: "unit" } },
          bind: "targets",
        },
        { kind: "deal", split: { bound: "targets" }, bindLethal: "killed" },
        {
          kind: "if",
          condition: { kind: "dealtLethal", bound: "killed" },
          then: { kind: "doThis", step: { kind: "gainXp", amount: 1 } },
        },
      ],
    });
  });

  it("rejects when there is no friendly unit to choose", () => {
    const game = makeGame({ p1: { hand: [alpha.id] }, p2: { base: [poro.id] } }, defs);
    setPool(game, 3, { calm: 1 });
    expect(rejectionOf(() => game.play(alpha.id)).code).toBe("no_legal_targets");
    expect(namedIn(game, "p1", "hand", alpha.id)).toHaveLength(1);
  });

  it("rejects when there is no enemy unit at a battlefield", () => {
    const game = makeGame(
      { p1: { hand: [alpha.id], base: [sergeant.id] }, p2: { base: [poro.id] } },
      defs,
    );
    setPool(game, 3, { calm: 1 });
    expect(rejectionOf(() => game.play(alpha.id)).code).toBe("no_legal_targets");
  });
});
