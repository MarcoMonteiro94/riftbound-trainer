import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  dummy,
  finishCombat,
  free,
  makeGame,
  mightOf,
  namedIn,
  placeAt,
  resolveAll,
  spellDef,
} from "./helpers";

const hierophant = free("Esteemed Hierophant");
const runeDef = free("Fury Rune");
const dummyUnit = dummy("enemy-dummy", 2);
const damageSpell = spellDef("damage-one", "Damage One");
const damageScript = {
  name: "Damage One",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "deal", target: { bound: "unit" }, amount: 2 },
    ],
  },
};
const abilityUnit = dummy("damage-ability-unit", 2);
const abilityScript = {
  name: abilityUnit.name,
  abilities: [
    {
      id: "dealTwo",
      kind: "activated",
      cost: {},
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "deal", target: { bound: "unit" }, amount: 2 },
        ],
      },
    },
  ],
};
const defs = defsOf(hierophant, runeDef, dummyUnit, damageSpell, abilityUnit);
const scripts = [damageScript, abilityScript];

function stage(options: { runes?: number; spellSeat?: "p1" | "p2"; ability?: boolean } = {}) {
  const runes = options.runes ?? 7;
  const spellSeat = options.spellSeat ?? "p2";
  const game = makeGame(
    {
      p1: {
        base: [hierophant.id, ...Array<string>(runes).fill(runeDef.id)],
        hand: spellSeat === "p1" ? [damageSpell.id] : [],
      },
      p2: {
        hand: spellSeat === "p2" ? [damageSpell.id] : [],
        base: options.ability ? [abilityUnit.id] : [],
      },
    },
    defs,
    scripts,
  );
  const [hierId] = namedIn(game, "p1", "base", hierophant.id);
  if (spellSeat === "p2") {
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
  }
  return { game, hierId: hierId! };
}

function castAt(game: ReturnType<typeof stage>["game"], seat: "p1" | "p2", target: string) {
  game.play(damageSpell.id, { seat });
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target]);
  resolveAll(game);
}

describe("Esteemed Hierophant: while you control 7+ runes, prevent all damage enemy spells and abilities would deal to me", () => {
  it("is registered with the dealDamage replacement", () => {
    expect(CARD_SCRIPTS["Esteemed Hierophant"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "dealDamage",
      filter: { self: true },
      mode: "instead",
      replaceWith: "skip",
    });
  });

  it("prevents enemy spell damage with 7 runes", () => {
    const { game, hierId } = stage({ runes: 7 });
    castAt(game, "p2", hierId);
    expect(game.state.cards[hierId]!.damage).toBe(0);
  });

  it("prevents enemy ability damage with 7 runes", () => {
    const { game, hierId } = stage({ runes: 7, ability: true });
    const [caster] = namedIn(game, "p2", "base", abilityUnit.id);
    game.apply({
      type: "activateAbility",
      seat: "p2",
      sourceId: caster!,
      abilityId: "dealTwo",
    });
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([hierId]);
    resolveAll(game);
    expect(game.state.cards[hierId]!.damage).toBe(0);
  });

  it("does not prevent with only 6 runes, nor own spell damage", () => {
    const six = stage({ runes: 6 });
    castAt(six.game, "p2", six.hierId);
    expect(six.game.state.cards[six.hierId]!.damage).toBe(2);

    const own = stage({ runes: 7, spellSeat: "p1" });
    castAt(own.game, "p1", own.hierId);
    expect(own.game.state.cards[own.hierId]!.damage).toBe(2);
  });

  it("does not prevent combat damage", () => {
    const equal = dummy("equal-defender", 5);
    const game = makeGame(
      {
        p1: { base: [hierophant.id, ...Array<string>(7).fill(runeDef.id)] },
        p2: { base: [equal.id] },
      },
      defsOf(hierophant, runeDef, equal),
      scripts,
    );
    const [hierId] = namedIn(game, "p1", "base", hierophant.id);
    const [enemy] = namedIn(game, "p2", "base", equal.id);
    placeAt(game, 0, "p2", [enemy!]);
    attack(game, [hierId!]);
    finishCombat(game);
    // Both deal 5: without a prevention of Combat damage, Hierophant dies.
    expect(namedIn(game, "p1", "trash", hierophant.id)).toHaveLength(1);
    void mightOf;
  });
});
