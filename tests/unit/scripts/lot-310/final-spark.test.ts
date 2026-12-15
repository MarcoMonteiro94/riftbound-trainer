import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  baseOf,
  cast,
  defsOf,
  free,
  makeGame,
  opponentsTurn,
  rejectionOf,
  toBattlefield,
} from "./helpers";

const spark = free("Final Spark");
const sergeant = free("Vanguard Sergeant");
const tank: CardDefinition = {
  id: "tank",
  name: "tank",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 9,
  tags: [],
};
const defs = defsOf(spark, sergeant, tank);

describe("Final Spark: [Action]. Deal 8 to a unit.", () => {
  it("is registered and keeps its printed [Action] timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Final Spark")).toBe(true);
    expect(spark.keywords).toEqual([{ id: "action" }]);
  });

  it("rejects the play with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [spark.id] } }, defs);
    expect(rejectionOf(() => game.play(spark.id)).code).toBe("no_legal_targets");
  });

  it("deals 8 to a unit in a Base, killing it", () => {
    const game = makeGame({ p1: { hand: [spark.id] }, p2: { base: [sergeant.id] } }, defs);
    const target = baseOf(game, "p2")[0]!;
    cast(game, spark.id);
    expect(game.state.cards[target]).toBeUndefined();
    expect(game.state.players.p2.trash.map((id) => game.state.cards[id]!.defId)).toEqual([
      sergeant.id,
    ]);
  });

  it("deals 8 to a unit at a battlefield and can target a friendly unit too", () => {
    const game = makeGame(
      { p1: { hand: [spark.id], base: [tank.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [mine] = baseOf(game, "p1");
    const [enemy] = baseOf(game, "p2");
    toBattlefield(game, enemy!, 0);
    toBattlefield(game, mine!, 1);
    cast(game, spark.id, [[mine!]]);
    expect(game.state.cards[mine!]).toMatchObject({ damage: 8 });
    expect(game.state.battlefields[1]!.units).toContain(mine);
  });

  it("leaves a 9-Might unit alive with 8 damage", () => {
    const game = makeGame({ p1: { hand: [spark.id] }, p2: { base: [tank.id] } }, defs);
    const target = baseOf(game, "p2")[0]!;
    cast(game, spark.id);
    expect(game.state.cards[target]).toMatchObject({ damage: 8 });
  });

  it("is an [Action]: not playable in the opponent's turn", () => {
    const game = makeGame({ p1: { hand: [spark.id] }, p2: { base: [tank.id] } }, defs);
    opponentsTurn(game);
    expect(rejectionOf(() => game.play(spark.id)).code).toBe("invalid_timing");
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [spark.id] }, p2: { base: [tank.id] } }, defs);
      cast(game, spark.id);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
