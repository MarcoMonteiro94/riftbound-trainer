import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  defsOf,
  driveWith,
  dummy,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  runCombat,
} from "./helpers";

const sivir = free("Sivir - Ambitious");
const weak = dummy("weak", 1);
const sturdy = dummy("sturdy", 4);
const big = dummy("big", 10);
const defs = defsOf(sivir, weak, sturdy, big);

describe("Sivir - Ambitious: [Deflect 2]. When I conquer after an attack with 5+ excess damage, may deal that much to an enemy unit.", () => {
  it("is registered with Deflect 2 and the excess-damage conquer trigger", () => {
    expect(CARD_SCRIPTS["Sivir - Ambitious"]!.keywords).toEqual([{ id: "deflect", value: 2 }]);
    expect(CARD_SCRIPTS["Sivir - Ambitious"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      trigger: {
        event: "scored",
        method: "conquer",
        filter: { self: true },
        condition: {
          kind: "all",
          conditions: [
            { kind: "attacker" },
            { kind: "excessDamageAssigned", whose: "you", compare: { op: "gte", value: 5 } },
          ],
        },
      },
    });
  });

  it("may deal the excess damage (6) to an enemy unit after conquering with 5+ excess", () => {
    const game = makeGame({ p1: { base: [sivir.id] }, p2: { base: [weak.id, big.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", sivir.id);
    const [small] = namedIn(game, "p2", "base", weak.id);
    const [target] = namedIn(game, "p2", "base", big.id);
    placeAt(game, 0, "p2", [small!]);
    runCombat(game, [id!], 0, {
      yesNo: () => true,
      pick: (options) => {
        expect([...options]).toEqual([target]);
        return [target!];
      },
    });
    expect(game.state.players.p1.points).toBe(1);
    expect(game.state.cards[target!]!.damage).toBe(6);
  });

  it("declining the optional trigger deals no damage", () => {
    const game = makeGame({ p1: { base: [sivir.id] }, p2: { base: [weak.id, big.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", sivir.id);
    const [small] = namedIn(game, "p2", "base", weak.id);
    const [target] = namedIn(game, "p2", "base", big.id);
    placeAt(game, 0, "p2", [small!]);
    runCombat(game, [id!], 0, { yesNo: () => false });
    expect(game.state.cards[target!]!.damage).toBe(0);
  });

  it("does not trigger when excess damage is below 5", () => {
    const game = makeGame({ p1: { base: [sivir.id] }, p2: { base: [sturdy.id, big.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", sivir.id);
    const [defender] = namedIn(game, "p2", "base", sturdy.id);
    const [target] = namedIn(game, "p2", "base", big.id);
    placeAt(game, 0, "p2", [defender!]);
    let asked = false;
    runCombat(game, [id!], 0, {
      yesNo: () => {
        asked = true;
        return false;
      },
    });
    expect(asked).toBe(false);
    expect(game.state.cards[target!]!.damage).toBe(0);
  });

  it("does not trigger when she conquers without an attack", () => {
    const game = makeGame({ p1: { base: [sivir.id] }, p2: { base: [big.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", sivir.id);
    conquerWith(game, [id!]);
    expect(() =>
      driveWith(game, () => {
        throw new Error("Unexpected decision");
      }),
    ).not.toThrow();
    resolveAll(game);
    expect(game.state.players.p1.points).toBe(1);
  });
});
