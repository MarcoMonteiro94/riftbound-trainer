import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  HIDDEN_DEF_ID,
  getMight,
  hasKeyword,
  hashState,
  projectState,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { costSchema, objectFilterSchema, triggerConditionSchema } from "@/lib/sim/scripts/schema";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  settleWith,
  type Game,
} from "../lot-387/helpers";

const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");

function giveTurn(game: Game, seat: "p1" | "p2") {
  game.edit((draft) => {
    draft.turn.turnPlayer = seat;
    draft.turn.phase = "main";
    draft.chain.priority = seat;
  });
}

const spellDef = (id: string, name: string): CardDefinition => ({
  id,
  name,
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "action" }],
});

describe("issue #430: DSL gaps", () => {
  it("accepts the new filter and trigger fields, and disempowerSelf in the schema", () => {
    expect(objectFilterSchema.safeParse({ type: "unit", empowered: true }).success).toBe(true);
    expect(objectFilterSchema.safeParse({ type: "unit", empowered: false }).success).toBe(true);
    expect(objectFilterSchema.safeParse({ type: "unit", empowered: "yes" }).success).toBe(false);
    expect(
      triggerConditionSchema.safeParse({
        event: "mightChanged",
        filter: { self: true },
        mightAtLeast: 10,
      }).success,
    ).toBe(true);
    expect(
      triggerConditionSchema.safeParse({ event: "mightChanged", mightAtLeast: "ten" }).success,
    ).toBe(false);
    expect(costSchema.safeParse({ disempowerSelf: true }).success).toBe(true);
  });

  it("registers every card of the lot and marks it Trainer-ready", () => {
    const lot = ["Ambessa - Matriarch of War", "Aurok General", "Renekton - Brute"];
    for (const name of lot) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});

describe("Ambessa - Matriarch of War: disempowerSelf cost and empower trigger", () => {
  const ambessa = free("Ambessa - Matriarch of War");
  const empowerSpell = spellDef("empower-test", "Empower Test");
  const empowerScript = {
    name: "Empower Test",
    abilities: [],
    effect: { kind: "empower", target: { type: "unit", controller: "friendly" } },
  };
  const empowerLegendSpell = spellDef("empower-legend-test", "Empower Legend Test");
  const empowerLegendScript = {
    name: "Empower Legend Test",
    abilities: [],
    effect: { kind: "empower", target: { type: "legend", controller: "friendly" } },
  };
  const counterSpell = spellDef("counter-ability-test", "Counter Ability Test");
  const counterScript = {
    name: "Counter Ability Test",
    abilities: [],
    keywords: [{ id: "reaction" }],
    effect: {
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "ability" }, count: { exact: 1 }, bind: "ability" },
        { kind: "counter", target: { bound: "ability" } },
      ],
    },
  };
  const defs = defsOf(ambessa, sergeant, empowerSpell, empowerLegendSpell, counterSpell, gust);

  function stage(
    options: {
      empowered?: boolean;
      unit?: boolean;
      exhausted?: boolean;
      enemy?: boolean;
    } = {},
  ) {
    const game = makeGame(
      {
        p1: {
          legend: ambessa.id,
          base: options.unit === false ? [] : [sergeant.id],
          hand: [empowerSpell.id, empowerLegendSpell.id, counterSpell.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: {
          base: options.enemy === true ? [sergeant.id] : [],
          hand: [empowerSpell.id, counterSpell.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
      [empowerScript, empowerLegendScript, counterScript],
    );
    const [legend] = namedIn(game, "p1", "legendZone", ambessa.id);
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.edit((draft) => {
      if (options.empowered === true) draft.cards[legend!]!.empowered = true;
      if (options.exhausted === true) draft.cards[legend!]!.exhausted = true;
    });
    giveTurn(game, "p1");
    return { game, legend: legend!, ally, enemy };
  }

  function activate(game: Game, legend: CardInstanceId) {
    return game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legend,
      abilityId: "disempowerExhaustReadyUnit",
    });
  }

  it("is registered with the trigger and the Disempower/Rainbow/Exhaust ability", () => {
    expect(CARD_SCRIPTS["Ambessa - Matriarch of War"]!.abilities).toEqual([
      {
        id: "onEmpowerElseEmpowerMe",
        kind: "triggered",
        trigger: { event: "becameEmpowered", player: "you", filter: { self: false } },
        effect: { kind: "empower", target: "self" },
      },
      {
        id: "disempowerExhaustReadyUnit",
        kind: "activated",
        cost: { disempowerSelf: true, power: ["A"], exhaustSelf: true },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
            { kind: "ready", target: { bound: "unit" } },
          ],
        },
      },
    ]);
  });

  it("empowers Ambessa when you empower another unit", () => {
    const { game, legend } = stage();
    game.play(empowerSpell.id, { seat: "p1" });
    resolveAll(game);
    expect(game.state.cards[legend]!.empowered).toBe(true);
  });

  it("does not trigger when an opponent empowers a unit", () => {
    const { game, legend, enemy } = stage({ enemy: true });
    giveTurn(game, "p2");
    game.play(empowerSpell.id, { seat: "p2" });
    resolveAll(game);
    expect(game.state.cards[enemy!]!.empowered).toBe(true);
    expect(game.state.cards[legend]!.empowered).toBeUndefined();
  });

  it("does not trigger when Ambessa herself is empowered", () => {
    const { game, legend } = stage();
    game.play(empowerLegendSpell.id, { seat: "p1" });
    game.passBoth();
    expect(game.state.cards[legend]!.empowered).toBe(true);
    // Her trigger for "something else" must not have fired for herself.
    expect(game.state.chain.items).toEqual([]);
    expect(game.state.pendingTriggers).toEqual([]);
  });

  it("pays Disempower, Rainbow and Exhaust on activation, before the ability resolves", () => {
    const { game, legend, ally } = stage({ empowered: true });
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
      draft.cards[ally!]!.exhausted = true;
    });
    activate(game, legend);
    expect(game.state.cards[legend]!.empowered).toBeUndefined();
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.universal).toBe(0);
    expect(game.state.cards[ally!]!.exhausted).toBe(true);
    resolveAll(game);
    expect(game.state.cards[ally!]!.exhausted).toBe(false);
  });

  it("keeps the cost paid when the ability is Countered", () => {
    const { game, legend, ally } = stage({ empowered: true });
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
      draft.cards[ally!]!.exhausted = true;
    });
    activate(game, legend);
    const item = game.state.chain.items.find((entry) => entry.kind === "ability")!;
    expect(item).toBeDefined();
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(counterSpell.id, { seat: "p2" });
    settleWith(game, () => [item.id as never]);
    expect(game.state.cards[legend]!.empowered).toBeUndefined();
    expect(game.state.cards[legend]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.universal).toBe(0);
    expect(game.state.cards[ally!]!.exhausted).toBe(true);
  });

  it("rejects the activation when not Empowered, exhausted, unpowered, or with no unit", () => {
    const notEmpowered = stage();
    notEmpowered.game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    expect(rejectionOf(() => activate(notEmpowered.game, notEmpowered.legend)).code).toBe(
      "cannot_pay_cost",
    );

    const exhausted = stage({ empowered: true, exhausted: true });
    exhausted.game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    expect(rejectionOf(() => activate(exhausted.game, exhausted.legend)).code).toBe(
      "card_exhausted",
    );

    const unpowered = stage({ empowered: true });
    expect(rejectionOf(() => activate(unpowered.game, unpowered.legend)).code).toBe(
      "cannot_pay_cost",
    );

    const noUnit = stage({ empowered: true, unit: false });
    noUnit.game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    expect(rejectionOf(() => activate(noUnit.game, noUnit.legend)).code).toBe("no_legal_targets");
  });

  it("only offers units as the target of Ready a unit", () => {
    const { game, legend, ally, enemy } = stage({ empowered: true, enemy: true });
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    activate(game, legend);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      seat: "p1",
      options: [ally, enemy],
    });
    game.decide([enemy!]);
    resolveAll(game);
    expect(game.state.cards[legend]!.empowered).toBeUndefined();
  });
});

describe("Aurok General: empowered filter in passives", () => {
  const aurok = free("Aurok General");
  const defs = defsOf(aurok, sergeant, gust);

  function stage() {
    const game = makeGame(
      {
        p1: {
          base: [aurok.id, sergeant.id, sergeant.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { base: [sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [general] = namedIn(game, "p1", "base", aurok.id);
    const [allyA, allyB] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    giveTurn(game, "p1");
    return { game, general: general!, allyA: allyA!, allyB: allyB!, enemy: enemy! };
  }

  it("is registered with Empower [3][order] and the Empowered Might passive", () => {
    expect(CARD_SCRIPTS["Aurok General"]!.keywords).toEqual([
      { id: "empower", value: { energy: 3, power: ["order"] } },
      {
        id: "empowered",
        ability: {
          id: "empoweredUnitsMight",
          kind: "passive",
          effects: [
            {
              affects: { type: "unit", controller: "friendly", empowered: true },
              op: { kind: "modifyMight", amount: 2 },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      },
    ]);
  });

  it("gives +2 Might only to your Empowered units while Aurok is Empowered (including himself)", () => {
    const { game, general, allyA, allyB, enemy } = stage();
    game.edit((draft) => {
      draft.cards[allyA]!.empowered = true;
      draft.cards[enemy]!.empowered = true;
    });
    const baseGeneral = mightOf(game, general);
    const baseAlly = mightOf(game, allyA);
    const baseAllyB = mightOf(game, allyB);
    const baseEnemy = mightOf(game, enemy);
    // Aurok is not Empowered yet: the passive is off.
    expect(mightOf(game, allyA)).toBe(baseAlly);

    game.edit((draft) => {
      draft.runePools.p1.energy = 3;
      draft.runePools.p1.power.order = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: general,
      abilityId: "kw:empower:0",
    });
    resolveAll(game);
    expect(game.state.cards[general]!.empowered).toBe(true);
    expect(mightOf(game, general)).toBe(baseGeneral + 2);
    expect(mightOf(game, allyA)).toBe(baseAlly + 2);
    expect(mightOf(game, allyB)).toBe(baseAllyB);
    expect(mightOf(game, enemy)).toBe(baseEnemy);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.order).toBe(0);
  });

  it("rejects Empower without its cost and once already Empowered", () => {
    const { game, general } = stage();
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: general,
          abilityId: "kw:empower:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    game.edit((draft) => {
      draft.runePools.p1.energy = 6;
      draft.runePools.p1.power.order = 2;
      draft.cards[general]!.empowered = true;
    });
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: general,
          abilityId: "kw:empower:0",
        }),
      ).code,
    ).toBe("condition_not_met");
  });
});

describe("Renekton - Brute: Might threshold trigger", () => {
  const renekton = free("Renekton - Brute");
  const boost = spellDef("boost-test", "Boost Test");
  const boostScript = {
    name: "Boost Test",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "friendly" },
          count: { exact: 1 },
          bind: "unit",
        },
        { kind: "giveMight", target: { bound: "unit" }, amount: 7, duration: "thisTurn" },
      ],
    },
  };
  const defs = defsOf(renekton, sergeant, boost, gust);

  function stage() {
    const game = makeGame(
      {
        p1: {
          base: [renekton.id],
          hand: [boost.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { base: [sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
      [boostScript],
    );
    const [unit] = namedIn(game, "p1", "base", renekton.id);
    giveTurn(game, "p1");
    return { game, unit: unit! };
  }

  function giveMight(game: Game, unit: CardInstanceId) {
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: unit,
      abilityId: "giveMight",
    });
    resolveAll(game);
  }

  it("is registered with Give +1 Might, the threshold trigger and Empowered Deflect/Ganking", () => {
    expect(CARD_SCRIPTS["Renekton - Brute"]!.abilities).toEqual([
      {
        id: "giveMight",
        kind: "activated",
        cost: { energy: 1 },
        effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
      },
      {
        id: "onMightReachesTen",
        kind: "triggered",
        trigger: { event: "mightChanged", filter: { self: true }, mightAtLeast: 10 },
        effect: { kind: "empower", target: "self" },
      },
    ]);
    expect(CARD_SCRIPTS["Renekton - Brute"]!.keywords).toMatchObject([
      {
        id: "empowered",
        ability: {
          kind: "passive",
          effects: [
            { affects: "self", op: { kind: "grantKeyword", keyword: { id: "deflect" } } },
            { affects: "self", op: { kind: "grantKeyword", keyword: { id: "ganking" } } },
          ],
        },
      },
    ]);
  });

  it("gives +1 Might this turn for 1 Energy and reaches 10 to Empower itself", () => {
    const { game, unit } = stage();
    expect(mightOf(game, unit)).toBe(4);
    expect(hasKeyword(game.state, game.defs, unit, "deflect", providers)).toBe(false);
    expect(hasKeyword(game.state, game.defs, unit, "ganking", providers)).toBe(false);
    game.edit((draft) => {
      draft.runePools.p1.energy = 6;
    });
    for (let i = 0; i < 5; i += 1) giveMight(game, unit);
    expect(mightOf(game, unit)).toBe(9);
    expect(game.state.cards[unit]!.empowered).toBeUndefined();
    expect(game.state.runePools.p1.energy).toBe(1);

    giveMight(game, unit);
    expect(mightOf(game, unit)).toBe(10);
    expect(game.state.cards[unit]!.empowered).toBe(true);
    expect(hasKeyword(game.state, game.defs, unit, "deflect", providers)).toBe(true);
    expect(hasKeyword(game.state, game.defs, unit, "ganking", providers)).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("triggers when a single effect raises Might from 4 to 11", () => {
    const { game, unit } = stage();
    game.play(boost.id, { seat: "p1" });
    resolveAll(game);
    expect(mightOf(game, unit)).toBe(11);
    expect(game.state.cards[unit]!.empowered).toBe(true);
  });

  it("does not trigger when Might rises below 10 or rises from 10 to 11", () => {
    const below = stage();
    below.game.edit((draft) => {
      draft.effects.push({
        id: "test:might",
        timestamp: 1,
        sourceId: below.unit,
        target: below.unit,
        layer: 4,
        op: { kind: "modifyMight", amount: 4 },
        duration: "permanent",
      });
      draft.runePools.p1.energy = 1;
    });
    expect(mightOf(below.game, below.unit)).toBe(8);
    giveMight(below.game, below.unit);
    expect(mightOf(below.game, below.unit)).toBe(9);
    expect(below.game.state.cards[below.unit]!.empowered).toBeUndefined();

    const above = stage();
    above.game.edit((draft) => {
      draft.effects.push({
        id: "test:might",
        timestamp: 1,
        sourceId: above.unit,
        target: above.unit,
        layer: 4,
        op: { kind: "modifyMight", amount: 6 },
        duration: "permanent",
      });
      draft.runePools.p1.energy = 1;
    });
    expect(mightOf(above.game, above.unit)).toBe(10);
    giveMight(above.game, above.unit);
    expect(mightOf(above.game, above.unit)).toBe(11);
    expect(above.game.state.cards[above.unit]!.empowered).toBeUndefined();
  });

  it("rejects Give +1 Might without 1 Energy", () => {
    const { game, unit } = stage();
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: unit,
          abilityId: "giveMight",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});

describe("issue #430: purity, determinism and projection", () => {
  it("replays deterministically and keeps hidden hands hidden", () => {
    const renekton = free("Renekton - Brute");
    const defs = defsOf(renekton, sergeant, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            base: [renekton.id],
            mainDeck: Array<string>(4).fill(gust.id),
          },
          p2: { hand: [gust.id, sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
        },
        defs,
      );
      const [unit] = namedIn(game, "p1", "base", renekton.id);
      giveTurn(game, "p1");
      game.edit((draft) => {
        draft.runePools.p1.energy = 6;
      });
      for (let i = 0; i < 6; i += 1) {
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: unit!,
          abilityId: "giveMight",
        });
        resolveAll(game);
      }
      expect(game.state.cards[unit!]!.empowered).toBe(true);
      const view = projectState(game.state, "p1");
      const handHandle = view.players.p2.hand[0]!;
      expect(view.cards[handHandle]!.defId).toBe(HIDDEN_DEF_ID);
      for (const id of game.state.players.p2.hand) expect(view.cards[id]).toBeUndefined();
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
