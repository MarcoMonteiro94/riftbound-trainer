import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const helm = free("Helm of Suppression");
const rally = def("Rally the Troops");
const defs = defsOf(helm, rally);

function p2Turn(game: Game) {
  game.edit((draft) => {
    draft.turn.turnPlayer = "p2";
    draft.chain.priority = "p2";
  });
}

describe("Helm of Suppression: Empower [4][calm]; opponents' spells cost [1] more, or [1][rainbow] instead if Empowered.", () => {
  it("is registered with the Empower cost and the two conditional opponent-spell passives", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Helm of Suppression")).toBe(true);
    expect(CARD_SCRIPTS["Helm of Suppression"]!.keywords).toEqual([
      { id: "empower", value: { energy: 4, power: ["calm"] } },
    ]);
    expect(CARD_SCRIPTS["Helm of Suppression"]!.abilities).toMatchObject([
      {
        kind: "passive",
        condition: { kind: "not", condition: { kind: "sourceEmpowered" } },
        effects: [
          {
            affects: { player: "opponent" },
            op: { kind: "modifyCost", sourceType: "spell", increase: { energy: 1 } },
          },
        ],
      },
      {
        kind: "passive",
        condition: { kind: "sourceEmpowered" },
        effects: [
          {
            affects: { player: "opponent" },
            op: {
              kind: "modifyCost",
              sourceType: "spell",
              increase: { energy: 1, power: ["A"] },
            },
          },
        ],
      },
    ]);
  });

  it("makes an opponent's spell cost [1] more, or [1][rainbow] more while Helm is Empowered", () => {
    const game = makeGame({ p1: { base: [helm.id] }, p2: { hand: [rally.id] } }, defs);
    p2Turn(game);
    game.edit((draft) => {
      draft.runePools.p2.energy = 2;
    });
    expect(rejectionOf(() => game.play(rally.id, { seat: "p2" })).code).toBe("cannot_pay_cost");
    game.edit((draft) => {
      draft.runePools.p2.energy = 3;
    });
    game.play(rally.id, { seat: "p2" });
    resolveAll(game);
    expect(game.state.runePools.p2.energy).toBe(0);

    const empowered = makeGame({ p1: { base: [helm.id] }, p2: { hand: [rally.id] } }, defs);
    const [helmId] = namedIn(empowered, "p1", "base", helm.id);
    empowered.edit((draft) => {
      draft.runePools.p1.energy = 4;
      draft.runePools.p1.power.calm = 1;
    });
    empowered.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: helmId!,
      abilityId: "kw:empower:0",
    });
    resolveAll(empowered);
    expect(empowered.state.cards[helmId!]!.empowered).toBe(true);

    p2Turn(empowered);
    empowered.edit((draft) => {
      draft.runePools.p2.energy = 3;
    });
    expect(rejectionOf(() => empowered.play(rally.id, { seat: "p2" })).code).toBe(
      "cannot_pay_cost",
    );
    empowered.edit((draft) => {
      draft.runePools.p2.universal = 1;
    });
    empowered.play(rally.id, { seat: "p2" });
    resolveAll(empowered);
    expect(empowered.state.runePools.p2.energy).toBe(0);
    expect(empowered.state.runePools.p2.universal).toBe(0);
  });
});
