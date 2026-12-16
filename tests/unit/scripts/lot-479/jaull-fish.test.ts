import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, driveWith, makeGame, namedIn, setPool } from "./helpers";

const jaull = def("Jaull-Fish");
const poro = def("Daring Poro");
const defs = defsOf(jaull, poro);

function playJaull(
  setup: Parameters<typeof makeGame>[0],
  energy: number,
  body: number,
  accelerate = false,
) {
  const game = makeGame(setup, defs);
  setPool(game, energy, { body });
  game.play(jaull.id);
  driveWith(game, (decision) => {
    if (decision.kind === "yesNo") return accelerate;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return game;
}

describe("Jaull-Fish: [Accelerate]. I cost [2] less for each of your [Mighty] units.", () => {
  it("is registered with Accelerate and the doubled Mighty discount", () => {
    expect(CARD_SCRIPTS["Jaull-Fish"]!.keywords).toEqual([{ id: "accelerate" }]);
    expect(CARD_SCRIPTS["Jaull-Fish"]!.abilities).toMatchObject([
      {
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: {
              kind: "modifyCost",
              discount: {
                component: "energy",
                amount: {
                  multiply: {
                    factor: 2,
                    amount: { countOf: { type: "unit", controller: "friendly", mighty: true } },
                  },
                },
              },
            },
          },
        ],
      },
    ]);
  });

  it("discounts [2] Energy per friendly Mighty unit, ignoring enemy ones and non-Mighty ones", () => {
    // Two friendly Mighty units (copies of Jaull-Fish) and one enemy Mighty unit:
    // 7 Energy - 2 * 2 = 3 Energy, plus its 2 Body Power.
    const game = playJaull(
      {
        p1: { hand: [jaull.id], base: [jaull.id, jaull.id, poro.id] },
        p2: { base: [jaull.id] },
      },
      3,
      2,
    );
    expect(game.state.runePools.p1).toMatchObject({ energy: 0, power: { body: 0 } });
    expect(namedIn(game, "p1", "base", jaull.id).length).toBeGreaterThanOrEqual(3);
  });

  it("does not discount when no friendly unit is Mighty", () => {
    const game = playJaull(
      {
        p1: { hand: [jaull.id], base: [poro.id] },
        p2: { base: [jaull.id] },
      },
      7,
      2,
    );
    expect(game.state.runePools.p1).toMatchObject({ energy: 0, power: { body: 0 } });
    expect(namedIn(game, "p1", "base", jaull.id)).toHaveLength(1);
  });

  it("offers Accelerate and enters ready when its additional cost is paid", () => {
    // One friendly Mighty: 5 Energy + 2 Body; Accelerate adds [1][Body].
    const game = playJaull({ p1: { hand: [jaull.id], base: [jaull.id] }, p2: {} }, 6, 3, true);
    const entered = namedIn(game, "p1", "base", jaull.id).at(-1)!;
    expect(game.state.cards[entered]!.exhausted).toBe(false);
    expect(game.state.runePools.p1).toMatchObject({ energy: 0, power: { body: 0 } });
  });
});
