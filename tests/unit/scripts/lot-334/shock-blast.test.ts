import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, placeAt, rejectionOf, resolveAll } from "./helpers";

const shock = def("Shock Blast");
const gear = free("Hunter's Machete");
const base = free("Vanguard Sergeant");
const tough = { ...base, id: "tough", name: "tough", might: 8 };
const defs = defsOf(shock, gear, tough);

function stage(empowered: "none" | "friendly" | "enemy") {
  const game = makeGame(
    {
      p1: { hand: [shock.id], base: empowered === "friendly" ? [gear.id] : [] },
      p2: { base: [tough.id, ...(empowered === "enemy" ? [gear.id] : [])] },
    },
    defs,
  );
  const [enemy] = namedIn(game, "p2", "base", tough.id);
  placeAt(game, 0, "p2", [enemy!]);
  if (empowered === "friendly") {
    const [object] = namedIn(game, "p1", "base", gear.id);
    game.edit((draft) => {
      draft.cards[object!]!.empowered = true;
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.power.mind = 1;
    });
  } else if (empowered === "enemy") {
    const [object] = namedIn(game, "p2", "base", gear.id);
    game.edit((draft) => {
      draft.cards[object!]!.empowered = true;
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.power.mind = 1;
    });
  } else {
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.power.mind = 1;
    });
  }
  return { game, enemy: enemy! };
}

describe("Shock Blast: [Action]. This costs [2] less if you control something that's [Empowered]. Deal 4 to a unit at a battlefield.", () => {
  it("is registered with the Action timing, the discount condition and the deal", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Shock Blast")).toBe(true);
    expect(shock.keywords).toContainEqual({ id: "action" });
    expect(CARD_SCRIPTS["Shock Blast"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: {
        kind: "count",
        filter: { empowered: true, controller: "friendly" },
        compare: { op: "gte", value: 1 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", discount: { amount: 2 } },
        },
      ],
    });
    expect(CARD_SCRIPTS["Shock Blast"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit", location: "battlefield" }, bind: "target" },
        { kind: "deal", target: { bound: "target" }, amount: 4 },
      ],
    });
  });

  it("costs 3 without an Empowered object and deals 4 to a unit at a battlefield", () => {
    const { game, enemy } = stage("none");
    game.play(shock.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.cards[enemy]!.damage).toBe(4);
  });

  it("costs 2 less with a friendly Empowered object, but not with an enemy's", () => {
    const friendly = stage("friendly");
    friendly.game.play(shock.id);
    resolveAll(friendly.game);
    expect(friendly.game.state.runePools.p1.energy).toBe(2);
    expect(friendly.game.state.cards[friendly.enemy]!.damage).toBe(4);

    const enemy = stage("enemy");
    enemy.game.play(shock.id);
    resolveAll(enemy.game);
    expect(enemy.game.state.runePools.p1.energy).toBe(0);
    expect(enemy.game.state.cards[enemy.enemy]!.damage).toBe(4);
  });

  it("rejects the play without a unit at a battlefield", () => {
    const game = makeGame({ p1: { hand: [shock.id] }, p2: { base: [tough.id] } }, defs);
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.power.mind = 1;
    });
    expect(rejectionOf(() => game.play(shock.id)).code).toBe("no_legal_targets");
    expect(namedIn(game, "p1", "hand", shock.id)).toHaveLength(1);
  });
});
