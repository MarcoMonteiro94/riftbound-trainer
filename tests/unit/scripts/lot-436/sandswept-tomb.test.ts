import { describe, expect, it } from "vitest";
import { moveCard, type CardDefinition, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  def,
  defsOf,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  type Game,
} from "./helpers";

const tomb = def("Sandswept Tomb");

const unit: CardDefinition = {
  id: "tomb-unit",
  name: "Tomb Unit",
  type: "unit",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
};

const anyUnitSpell: CardDefinition = {
  id: "any-unit-spell",
  name: "Any Unit Spell",
  type: "spell",
  domains: ["chaos"],
  energyCost: 1,
  powerCost: ["chaos"],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [{ kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" }],
  },
};

const enemySpell: CardDefinition = {
  id: "enemy-spell",
  name: "Enemy Spell",
  type: "spell",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "target",
      },
    ],
  },
};

const defs = defsOf(tomb, unit, anyUnitSpell, enemySpell);

function stage(options: { enemyHere?: boolean } = {}) {
  const enemyHere = options.enemyHere ?? true;
  const game = makeGame(
    {
      p1: { hand: [anyUnitSpell.id, enemySpell.id], base: [unit.id, unit.id] },
      p2: { hand: [anyUnitSpell.id], base: [unit.id] },
    },
    defs,
  );
  becomeField(game, 0, "Sandswept Tomb", null);
  const [ally, allyBase] = namedIn(game, "p1", "base", unit.id);
  const [enemy] = namedIn(game, "p2", "base", unit.id);
  game.edit((draft) => {
    draft.players.p1.base = draft.players.p1.base.filter((id) => id !== ally);
    if (enemyHere) {
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== enemy);
      draft.battlefields[0]!.units.push(ally!, enemy!);
    } else {
      draft.battlefields[0]!.units.push(ally!);
    }
  });
  return { game, ally: ally!, allyBase: allyBase!, enemy: enemy! };
}

function pool(game: Game, seat: "p1" | "p2") {
  game.edit((draft) => {
    draft.runePools[seat].energy = 1;
    draft.runePools[seat].power.chaos = 1;
  });
}

function castOn(game: Game, target: CardInstanceId, seat: "p1" | "p2" = "p1") {
  game.play(anyUnitSpell.id, { seat });
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat });
  game.decide([target]);
  expect(game.state.pendingDecision).toBeNull();
  resolveAll(game);
}

describe("Sandswept Tomb: Each spell that chooses one or more units here that are friendly to it costs [A] less.", () => {
  it("is registered with a spell-only modifier for either player", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sandswept Tomb")).toBe(true);
    expect(CARD_SCRIPTS["Sandswept Tomb"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            sourceType: "spell",
            choosesTarget: { type: "unit", controller: "friendly", location: "here" },
            discount: { component: "power", amount: 1 },
          },
        },
        {
          affects: { player: "opponent" },
          op: {
            kind: "modifyCost",
            sourceType: "spell",
            choosesTarget: { type: "unit", controller: "friendly", location: "here" },
            discount: { component: "power", amount: 1 },
          },
        },
      ],
    });
  });

  it("discounts [A] when the spell chooses a friendly unit here", () => {
    const { game, ally } = stage();
    pool(game, "p1");
    castOn(game, ally);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(1);
  });

  it.each(["base", "enemy"] as const)(
    "charges full cost when the spell chooses a %s unit",
    (kind) => {
      const { game, allyBase, enemy } = stage();
      pool(game, "p1");
      castOn(game, kind === "base" ? allyBase : enemy);
      expect(game.state.runePools.p1.energy).toBe(0);
      expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
    },
  );

  it("also discounts the opponent's spell choosing their friendly unit here", () => {
    const { game, enemy } = stage();
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.turn.phase = "main";
      draft.chain.priority = "p2";
    });
    pool(game, "p2");
    castOn(game, enemy, "p2");
    expect(game.state.runePools.p2.energy).toBe(0);
    expect(game.state.runePools.p2.power.chaos ?? 0).toBe(1);
  });

  it("rejects a spell with no legal target without spending", () => {
    const { game, enemy } = stage({ enemyHere: false });
    game.edit((draft) => {
      moveCard(draft, enemy, { zone: "trash", seat: "p2" });
    });
    pool(game, "p1");
    expect(rejectionOf(() => game.play(enemySpell.id)).code).toBe("no_legal_targets");
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.runePools.p1.power.chaos).toBe(1);
  });
});
