import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { def, defsOf, driveWith, free, makeGame, namedIn, rejectionOf, setPool } from "./helpers";

const jayce = free("Jayce - Man of Progress");
const cull = def("Cull");
const brutalizer = def("Brutalizer");
const armory = def("Vanguard Armory");
const bottled = def("Bottled Constellation");
const defs = defsOf(jayce, cull, brutalizer, armory, bottled);

function playJayce(
  setup: Parameters<typeof makeGame>[0],
  accept: boolean,
  pick?: (options: readonly CardInstanceId[]) => CardInstanceId,
) {
  const game = makeGame(setup, defs);
  const asked = { options: [] as (readonly CardInstanceId[])[], may: false };
  game.play(jayce.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly CardInstanceId[];
      asked.options.push(options);
      return [pick?.(options) ?? options[0]!];
    }
    if (decision.kind === "yesNo") {
      asked.may = true;
      return accept;
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return { game, asked };
}

describe("Jayce - Man of Progress: may kill a friendly gear to play a cheap gear ignoring its Energy cost this turn", () => {
  it("kills only a friendly gear, then discounts a hand gear costing 7 or less but still pays Power", () => {
    const { game, asked } = playJayce(
      {
        p1: { hand: [jayce.id, armory.id], base: [cull.id] },
        p2: { base: [cull.id] },
      },
      true,
    );
    const [enemyGear] = namedIn(game, "p2", "base", cull.id);
    expect(asked.may).toBe(true);
    expect(namedIn(game, "p1", "trash", cull.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", cull.id)).toEqual([enemyGear]);

    setPool(game, 0, { order: 1 });
    game.play(armory.id);
    expect(namedIn(game, "p1", "base", armory.id)).toHaveLength(1);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.order ?? 0).toBe(0);
  });

  it("does not discount a gear whose Energy cost is more than 7", () => {
    const { game } = playJayce(
      {
        p1: { hand: [jayce.id, bottled.id], base: [cull.id] },
      },
      true,
    );
    setPool(game, 0, { mind: 2 });
    expect(rejectionOf(() => game.play(bottled.id)).code).toBe("cannot_pay_cost");
  });

  it("declining the kill leaves the gear and gives no discount", () => {
    const { game, asked } = playJayce(
      { p1: { hand: [jayce.id, brutalizer.id], base: [cull.id] } },
      false,
    );
    expect(asked.may).toBe(true);
    expect(namedIn(game, "p1", "base", cull.id)).toHaveLength(1);
    setPool(game, 2);
    game.play(brutalizer.id);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("does not ask when there is no friendly gear", () => {
    const { game, asked } = playJayce(
      {
        p1: { hand: [jayce.id, brutalizer.id] },
        p2: { base: [cull.id] },
      },
      true,
    );
    expect(asked.may).toBe(false);
    expect(namedIn(game, "p2", "base", cull.id)).toHaveLength(1);
  });
});
