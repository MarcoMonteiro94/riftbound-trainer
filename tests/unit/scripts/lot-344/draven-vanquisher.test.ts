import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  dummy,
  free,
  goldTokens,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  runCombat,
  setPool,
} from "./helpers";

const draven = free("Draven - Vanquisher");
const weak = dummy("weak", 1);
const big = dummy("big", 9);
const defs = defsOf(draven, weak, big);

describe("Draven - Vanquisher: win a combat -> Gold; attack or defend -> may pay fury for +2 Might.", () => {
  it("is registered with the combat win and attack/defend triggers", () => {
    expect(CARD_SCRIPTS["Draven - Vanquisher"]!.abilities).toMatchObject([
      {
        kind: "triggered",
        trigger: { event: "combatEnded", filter: { self: true } },
        effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
      },
      {
        kind: "triggered",
        trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
        optional: true,
        cost: { power: ["fury"] },
      },
      {
        kind: "triggered",
        trigger: { event: "combatStarted", role: "defender", filter: { self: true } },
        optional: true,
        cost: { power: ["fury"] },
      },
    ]);
  });

  it("plays a Gold token exhausted when it wins a combat", () => {
    const game = makeGame({ p1: { base: [draven.id] }, p2: { base: [weak.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", draven.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    runCombat(game, [id!], 0, { yesNo: () => false });
    expect(game.state.battlefields[0]!.units).toContain(id);
    const gold = goldTokens(game, "p1");
    expect(gold).toHaveLength(1);
    expect(game.state.cards[gold[0]!]!.exhausted).toBe(true);
  });

  it("does not play Gold when it loses the combat", () => {
    const game = makeGame({ p1: { base: [draven.id] }, p2: { base: [big.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", draven.id);
    const [enemy] = namedIn(game, "p2", "base", big.id);
    placeAt(game, 0, "p2", [enemy!]);
    runCombat(game, [id!], 0, { yesNo: () => false });
    expect(namedIn(game, "p1", "base", draven.id)).toHaveLength(0);
    expect(goldTokens(game, "p1")).toHaveLength(0);
  });

  it("may pay fury when attacking to get +2 Might this turn", () => {
    const game = makeGame({ p1: { base: [draven.id] }, p2: { base: [weak.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", draven.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    setPool(game, 0, { fury: 1 });
    runCombat(game, [id!], 0, { yesNo: () => true });
    expect(mightOf(game, id!)).toBe(6);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
  });

  it("declines the attack payment without spending fury or gaining Might", () => {
    const game = makeGame({ p1: { base: [draven.id] }, p2: { base: [weak.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", draven.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    setPool(game, 0, { fury: 1 });
    runCombat(game, [id!], 0, { yesNo: () => false });
    expect(mightOf(game, id!)).toBe(4);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(1);
  });

  it("may pay fury when defending to get +2 Might this turn", () => {
    const game = makeGame({ p1: { base: [weak.id] }, p2: { base: [draven.id] } }, defs);
    const [attacker] = namedIn(game, "p1", "base", weak.id);
    const [defender] = namedIn(game, "p2", "base", draven.id);
    placeAt(game, 0, "p2", [defender!]);
    setPool(game, 0, { fury: 1 }, "p2");
    runCombat(game, [attacker!], 0, { yesNo: () => true });
    expect(mightOf(game, defender!)).toBe(6);
    expect(game.state.runePools.p2.power.fury ?? 0).toBe(0);
  });

  it("does not offer paying fury when the controller has none", () => {
    const game = makeGame({ p1: { base: [draven.id] }, p2: { base: [weak.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", draven.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    let offered: readonly boolean[] = [];
    runCombat(game, [id!], 0, {
      yesNo: (decision) => {
        offered = decision.options as readonly boolean[];
        return false;
      },
    });
    expect(offered).toEqual([false]);
    expect(mightOf(game, id!)).toBe(4);
  });
});
