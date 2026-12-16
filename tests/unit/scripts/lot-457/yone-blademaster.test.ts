import { describe, expect, it } from "vitest";
import { hashState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const yone = free("Yone - Blademaster");
const enemy: CardDefinition = {
  id: "enemy-7",
  name: "Enemy Test",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 7,
  tags: [],
};
const defs = defsOf(yone, enemy);

type AssignOption = {
  total: number;
  targets: { id: string; lethalRemaining: number | null }[];
};

/** Answers Combat Damage assignments and settles the chain until the Combat ends. */
function finishCombat(game: Game) {
  for (let guard = 0; guard < 40; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision?.kind === "assignCombatDamage") {
      const [option] = decision.options as unknown as AssignOption[];
      game.decide(
        Object.fromEntries(
          option!.targets.map((target) => [target.id, target.lethalRemaining ?? option!.total]),
        ),
      );
      continue;
    }
    if (decision?.kind === "chooseObjects") {
      game.decide([decision.options[0] as string]);
      continue;
    }
    if (decision !== null) throw new Error(`Unexpected decision ${decision.kind}`);
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    break;
  }
}

describe("Yone - Blademaster: [Weaponmaster]. When I conquer an open battlefield, deal damage equal to my Might to an enemy unit in a base.", () => {
  it("is registered with Weaponmaster and the pre-event uncontrolled conquer trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Yone - Blademaster")).toBe(true);
    expect(CARD_SCRIPTS["Yone - Blademaster"]!.keywords).toEqual([{ id: "weaponmaster" }]);
    expect(CARD_SCRIPTS["Yone - Blademaster"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        filter: { self: true },
        beforeBattlefieldStatus: "uncontrolled",
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { controller: "enemy", location: "base" } },
          { kind: "deal", target: { bound: "enemy" }, amount: { mightOf: "self" } },
        ],
      },
    });
  });

  it("conquering an uncontrolled battlefield deals his Might (5) to an enemy unit in a base", () => {
    const game = makeGame({ p1: { base: [yone.id] }, p2: { base: [enemy.id] } }, defs);
    const [yoneId] = namedIn(game, "p1", "base", yone.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    conquerWith(game, [yoneId!]);
    resolveAll(game);
    expect(game.state.battlefields[0]!.controller).toBe("p1");
    expect(game.state.cards[enemyId!]!.damage).toBe(5);
  });

  it("does not trigger when there is no enemy unit in a base", () => {
    const game = makeGame({ p1: { base: [yone.id] } }, defs);
    const [yoneId] = namedIn(game, "p1", "base", yone.id);
    conquerWith(game, [yoneId!]);
    resolveAll(game);
    expect(game.state.battlefields[0]!.controller).toBe("p1");
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("chooses only enemy units in a base, not the ones at another battlefield", () => {
    const game = makeGame(
      { p1: { base: [yone.id] }, p2: { base: [enemy.id, enemy.id, enemy.id] } },
      defs,
    );
    const [yoneId] = namedIn(game, "p1", "base", yone.id);
    const [inBaseA, inBaseB, atOther] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 1, "p2", [atOther!]);
    conquerWith(game, [yoneId!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([inBaseA!, inBaseB!].sort());
    expect(optionsOf(game)).not.toContain(atOther);
  });

  it("does not trigger when the battlefield was controlled before the Conquer", () => {
    const defender = free("Daring Poro");
    const withDefender = defsOf(yone, enemy, defender);
    const game = makeGame(
      { p1: { base: [yone.id] }, p2: { base: [defender.id, enemy.id] } },
      withDefender,
    );
    const [yoneId] = namedIn(game, "p1", "base", yone.id);
    const [defenderId] = namedIn(game, "p2", "base", defender.id);
    const [enemyId] = namedIn(game, "p2", "base", enemy.id);
    placeAt(game, 0, "p2", [defenderId!]);
    attack(game, [yoneId!]);
    game.apply({ type: "passFocus", seat: "p1" });
    game.apply({ type: "passFocus", seat: "p2" });
    finishCombat(game);
    expect(game.state.battlefields[0]!.controller).toBe("p1");
    expect(game.state.cards[enemyId!]!.damage).toBe(0);
  });

  it("may decline Weaponmaster's optional Equip when played", () => {
    const axe = free("Spinning Axe");
    const withAxe = defsOf(yone, enemy, axe);
    const game = makeGame({ p1: { hand: [yone.id], base: [axe.id] } }, withAxe);
    const [gear] = namedIn(game, "p1", "base", axe.id);
    game.play(yone.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(game)).toEqual([gear!]);
    game.decide([]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBeUndefined();
    expect(namedIn(game, "p1", "base", yone.id)).toHaveLength(1);
  });

  it("is deterministic across replays", () => {
    const run = () => {
      const game = makeGame({ p1: { base: [yone.id] }, p2: { base: [enemy.id] } }, defs);
      const [yoneId] = namedIn(game, "p1", "base", yone.id);
      conquerWith(game, [yoneId!]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
