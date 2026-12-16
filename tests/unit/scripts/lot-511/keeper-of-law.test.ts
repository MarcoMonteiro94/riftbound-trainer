import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const keeper = def("Keeper of Law");
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const defs = defsOf(keeper, sergeant, poro);

const pool = (game: Game) => game.state.runePools.p1;

function gameWithBattlefield(units: readonly ("friendly" | "enemy")[], controller: "p1" | "p2") {
  const game = makeGame(
    {
      p1: {
        hand: [keeper.id],
        base: [...units.filter((side) => side === "friendly").map(() => sergeant.id)],
      },
      p2: {
        base: [...units.filter((side) => side === "enemy").map(() => poro.id)],
      },
    },
    defs,
  );
  const friendly = namedIn(game, "p1", "base", sergeant.id);
  const enemy = namedIn(game, "p2", "base", poro.id);
  const placed = units.map((side) => (side === "friendly" ? friendly.shift()! : enemy.shift()!));
  placeAt(game, 0, controller, placed);
  return game;
}

describe("Keeper of Law: I cost [2][order] less if you control a battlefield with exactly two units there.", () => {
  it("is registered with the conditioned energy and power discounts", () => {
    expect(CARD_SCRIPTS["Keeper of Law"]!.abilities).toMatchObject([
      {
        kind: "passive",
        condition: {
          kind: "battlefieldWithUnits",
          whose: "you",
          filter: { type: "unit" },
          compare: { op: "eq", value: 2 },
        },
        effects: [
          {
            affects: "self",
            op: { kind: "modifyCost", discount: { component: "energy", amount: 2 } },
          },
          {
            affects: "self",
            op: { kind: "modifyCost", discount: { component: "power", amount: 1 } },
          },
        ],
      },
    ]);
  });

  it("costs [3] with no Power on a battlefield you control with exactly two units", () => {
    const game = gameWithBattlefield(["friendly", "friendly"], "p1");
    setPool(game, 3);
    game.play(keeper.id);
    resolveAll(game);
    expect(pool(game).energy).toBe(0);
    expect(namedIn(game, "p1", "base", keeper.id)).toHaveLength(1);
  });

  it("counts enemy units at that battlefield too", () => {
    const game = gameWithBattlefield(["friendly", "enemy"], "p1");
    setPool(game, 3);
    game.play(keeper.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", keeper.id)).toHaveLength(1);
  });

  it("needs [5] and [order] when you control no battlefield with exactly two units", () => {
    for (const [units, controller] of [
      [["friendly"], "p1"],
      [["friendly", "friendly", "friendly"], "p1"],
      [["friendly", "friendly"], "p2"],
    ] as const) {
      const short = gameWithBattlefield(units, controller);
      setPool(short, 4);
      expect(rejectionOf(() => short.play(keeper.id)).code).toBe("cannot_pay_cost");

      const full = gameWithBattlefield(units, controller);
      setPool(full, 5, { order: 1 });
      full.play(keeper.id);
      resolveAll(full);
      expect(pool(full).energy).toBe(0);
      expect(pool(full).power.order ?? 0).toBe(0);
      expect(namedIn(full, "p1", "base", keeper.id)).toHaveLength(1);
    }
  });

  it("does not discount the opponent's cards", () => {
    const game = makeGame(
      { p1: { base: [sergeant.id, poro.id] }, p2: { hand: [keeper.id] } },
      defs,
    );
    const units = [
      ...namedIn(game, "p1", "base", sergeant.id),
      ...namedIn(game, "p1", "base", poro.id),
    ];
    placeAt(game, 0, "p1", units);
    game.edit((draft) => {
      draft.chain.priority = "p2";
      draft.turn.turnPlayer = "p2";
    });
    setPool(game, 4, {}, "p2");
    expect(rejectionOf(() => game.play(keeper.id, { seat: "p2" })).code).toBe("cannot_pay_cost");
  });
});
