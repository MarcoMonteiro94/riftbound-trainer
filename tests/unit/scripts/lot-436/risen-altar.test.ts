import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const altar = def("Risen Altar");
const anchor = free("Vanguard Sergeant");

const empoweredUnit: CardDefinition = {
  id: "empowered-test-unit",
  name: "Empowered Test Unit",
  type: "unit",
  domains: ["calm"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  keywords: [{ id: "empower", value: { energy: 2, power: ["calm"] } }],
  abilities: [
    {
      id: "other",
      kind: "activated",
      cost: { energy: 2 },
      effect: { kind: "gainXp", amount: 1 },
    },
  ],
};

const defs = defsOf(altar, anchor, empoweredUnit);

function stage(options: { unitAt?: "here" | "base"; controller?: "p1" | "p2" } = {}) {
  const unitAt = options.unitAt ?? "here";
  const game = makeGame(
    {
      p1: { base: [anchor.id, empoweredUnit.id] },
      p2: { base: [empoweredUnit.id] },
    },
    defs,
  );
  becomeField(game, 0, "Risen Altar", options.controller ?? "p1");
  const [ally] = namedIn(game, "p1", "base", empoweredUnit.id);
  const [defender] = namedIn(game, "p2", "base", empoweredUnit.id);
  const [anchorId] = namedIn(game, "p1", "base", anchor.id);
  placeAt(game, 0, "p1", unitAt === "here" ? [anchorId!, ally!] : [anchorId!]);
  return { game, unit: ally!, enemy: defender! };
}

function activate(game: Game, sourceId: string, abilityId: string, seat: "p1" | "p2" = "p1") {
  return game.apply({ type: "activateAbility", seat, sourceId, abilityId });
}

describe("Risen Altar: [Empower] costs of your units here cost [1] or [A] less.", () => {
  it("is registered with an Empower-only modifier for friendly units here", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Risen Altar")).toBe(true);
    expect(CARD_SCRIPTS["Risen Altar"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "source", filter: { type: "battlefield", controller: "friendly" } },
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            appliesTo: "activated",
            abilityKeyword: "empower",
            onlyCards: { type: "unit", controller: "friendly", location: "here" },
            discount: { component: "either", amount: 1 },
          },
        },
      ],
    });
  });

  it("discounts an Empower cost by 1 Energy when the controller chooses Energy", () => {
    const { game, unit } = stage();
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.power.calm = 1;
    });
    activate(game, unit, "kw:empower:0");
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseCostComponent",
      options: ["Energy", "Power"],
    });
    game.decide("Energy");
    expect(game.state.runePools.p1).toMatchObject({ energy: 2, power: { calm: 0 } });
    resolveAll(game);
    expect(game.state.cards[unit]!.empowered).toBe(true);
  });

  it("discounts an Empower cost by 1 Power when the controller chooses Power", () => {
    const { game, unit } = stage();
    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.power.calm = 1;
    });
    activate(game, unit, "kw:empower:0");
    game.decide("Power");
    expect(game.state.runePools.p1).toMatchObject({ energy: 1, power: { calm: 1 } });
  });

  it("rejects choosing the component that leaves the cost unpayable", () => {
    const { game, unit } = stage();
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.calm = 1;
    });
    activate(game, unit, "kw:empower:0");
    expect(rejectionOf(() => game.decide("Power")).code).toBe("cannot_pay_cost");
  });

  it("does not discount the unit's other activated abilities", () => {
    const { game, unit } = stage();
    game.edit((draft) => void (draft.runePools.p1.energy = 3));
    activate(game, unit, "other");
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.runePools.p1.energy).toBe(1);
    resolveAll(game);
  });

  it("does not discount a unit at the Base or an enemy unit here", () => {
    const home = stage({ unitAt: "base" });
    home.game.edit((draft) => {
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.power.calm = 1;
    });
    activate(home.game, home.unit, "kw:empower:0");
    expect(home.game.state.pendingDecision).toBeNull();
    expect(home.game.state.runePools.p1.energy).toBe(1);
    expect(home.game.state.runePools.p1.power.calm ?? 0).toBe(0);
    resolveAll(home.game);

    const enemy = stage();
    enemy.game.edit((draft) => {
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy.enemy);
      draft.battlefields[0]!.units.push(enemy.enemy);
      draft.turn.turnPlayer = "p2";
      draft.turn.phase = "main";
      draft.chain.priority = "p2";
      draft.runePools.p2.energy = 3;
      draft.runePools.p2.power.calm = 1;
    });
    activate(enemy.game, enemy.enemy, "kw:empower:0", "p2");
    expect(enemy.game.state.pendingDecision).toBeNull();
    expect(enemy.game.state.runePools.p2.energy).toBe(1);
    expect(enemy.game.state.runePools.p2.power.calm ?? 0).toBe(0);
    resolveAll(enemy.game);
  });
});
