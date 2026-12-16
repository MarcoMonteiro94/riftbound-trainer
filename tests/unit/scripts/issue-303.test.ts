import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import {
  DEFAULT_RULES,
  evaluateAmount,
  evaluateCondition,
  getMight,
  hashState,
  moveCard,
  objectsMatching,
  type CardDefinition,
  type CardInstanceId,
  type EvalContext,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  amountSchema,
  cardScriptSchema,
  conditionSchema,
  effectOpSchema,
  objectFilterSchema,
  stepSchema,
  validateScript,
} from "@/lib/sim/scripts";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./lot-317/helpers";
import { driveWith } from "./lot-331/helpers";

const NAMES = [
  "Alpha Strike",
  "Deathgrip",
  "Challenge",
  "Caitlyn - Patrolling",
  "Riposte",
  "Stormbringer",
  "Get Excited!",
  "Dr. Mundo - Expert",
  "Stare Down",
] as const;

const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

function ctxFor(game: Game, over: Partial<EvalContext> = {}): EvalContext {
  return {
    defs: game.defs,
    rules: DEFAULT_RULES,
    source: null,
    controller: "p1",
    bindings: {},
    ...over,
  };
}

describe("E11 (#303): dynamic values and relative comparisons", () => {
  it("accepts the new amounts, relative filters, conditions and dynamic Might ops", () => {
    const amounts = [
      { mightOf: "self" },
      { mightOf: { bound: "unit" } },
      { costOf: { bound: "spell" }, part: "energy" },
      { costOf: "self", part: "power" },
      { damageOn: "self" },
      { assaultOf: { bound: "unit" } },
      { countersOn: "self", counter: "buff" },
      { countersOn: { bound: "unit" } },
      { points: "you" },
      { points: "opponent" },
      { tagsAmong: ["Bird", "Cat", "Dog", "Poro"], of: { type: "unit" } },
      { excessDamage: true },
    ];
    for (const amount of amounts) {
      expect(amountSchema.safeParse(amount).success, JSON.stringify(amount)).toBe(true);
    }
    expect(amountSchema.safeParse({ mightOf: "other" }).success).toBe(false);
    expect(amountSchema.safeParse({ countersOn: "self", extra: 1 }).success).toBe(false);
    expect(amountSchema.safeParse({ tagsAmong: [] }).success).toBe(false);
    expect(amountSchema.safeParse({ excessDamage: false }).success).toBe(false);

    expect(
      objectFilterSchema.safeParse({ mightVsBound: { op: "lt", bound: { bound: "u" } } }).success,
    ).toBe(true);
    expect(
      objectFilterSchema.safeParse({ costVsBound: { op: "gte", bound: { bound: "s" } } }).success,
    ).toBe(true);
    expect(
      objectFilterSchema.safeParse({ mightVsBound: { op: "less", bound: { bound: "u" } } }).success,
    ).toBe(false);

    expect(
      conditionSchema.safeParse({
        kind: "attributeCompare",
        left: { attribute: "might", of: "self" },
        op: "gt",
        right: { attribute: "might", of: { bound: "u" } },
      }).success,
    ).toBe(true);
    expect(
      conditionSchema.safeParse({
        kind: "attributeCompare",
        left: { attribute: "power", of: "self" },
        op: "gt",
        right: 1,
      }).success,
    ).toBe(false);

    expect(
      stepSchema.safeParse({ kind: "deal", target: "self", amount: { mightOf: "self" } }).success,
    ).toBe(true);
    expect(
      stepSchema.safeParse({
        kind: "split",
        filter: { type: "unit" },
        total: { mightOf: "self" },
        bind: "t",
      }).success,
    ).toBe(true);
    expect(
      stepSchema.safeParse({
        kind: "giveMight",
        target: "self",
        amount: { costOf: { bound: "s" } },
        duration: "thisTurn",
      }).success,
    ).toBe(true);
    expect(
      effectOpSchema.safeParse({ kind: "modifyMight", amount: { points: "you" } }).success,
    ).toBe(true);
    expect(
      effectOpSchema.safeParse({ kind: "setBaseMight", value: { countOf: { zone: "trash" } } })
        .success,
    ).toBe(true);
    expect(effectOpSchema.safeParse({ kind: "modifyMight", amount: { upTo: 2 } }).success).toBe(
      false,
    );

    const script = {
      name: "Probe",
      abilities: [],
      effect: {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "u",
      },
    };
    expect(validateScript(cardScriptSchema.parse(script))).toEqual([]);
  });

  it("registers every acceptance card as Trainer-ready", () => {
    for (const name of NAMES) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });

  it("reads object attributes, points, tags and excess damage as amounts", () => {
    const sergeant = def("Vanguard Sergeant");
    const poro = def("Daring Poro");
    const mystic = def("Mystic Poro");
    const flash = def("Flash");
    const game = makeGame(
      {
        p1: { base: [sergeant.id, poro.id], hand: [flash.id] },
        p2: { base: [mystic.id] },
      },
      defsOf(sergeant, poro, mystic, flash),
    );
    const [sergeantId] = namedIn(game, "p1", "base", sergeant.id);
    const [poroId] = namedIn(game, "p1", "base", poro.id);
    const [flashId] = namedIn(game, "p1", "hand", flash.id);
    game.edit((draft) => {
      draft.cards[poroId!]!.damage = 2;
      draft.cards[poroId!]!.counters = { buff: 1, charge: 2 };
      draft.players.p1.points = 5;
      draft.players.p2.points = 3;
    });
    const c = ctxFor(game, {
      source: sergeantId!,
      bindings: { unit: [poroId!], spell: [flashId!] },
    });
    expect(evaluateAmount(game.state, { mightOf: "self" }, c)).toBe(4);
    expect(evaluateAmount(game.state, { mightOf: { bound: "unit" } }, c)).toBe(3);
    expect(evaluateAmount(game.state, { costOf: { bound: "spell" } }, c)).toBe(2);
    expect(evaluateAmount(game.state, { costOf: "self" }, c)).toBe(4);
    expect(evaluateAmount(game.state, { damageOn: { bound: "unit" } }, c)).toBe(2);
    expect(evaluateAmount(game.state, { assaultOf: { bound: "unit" } }, c)).toBe(1);
    expect(evaluateAmount(game.state, { assaultOf: "self" }, c)).toBe(0);
    expect(evaluateAmount(game.state, { countersOn: { bound: "unit" } }, c)).toBe(3);
    expect(evaluateAmount(game.state, { countersOn: { bound: "unit" }, counter: "buff" }, c)).toBe(
      1,
    );
    expect(evaluateAmount(game.state, { points: "you" }, c)).toBe(5);
    expect(evaluateAmount(game.state, { points: "opponent" }, c)).toBe(3);
    expect(
      evaluateAmount(
        game.state,
        {
          tagsAmong: ["Poro", "Demacia", "Bird"],
          of: { type: "unit", controller: "friendly" },
        },
        c,
      ),
    ).toBe(2);
    expect(evaluateAmount(game.state, { excessDamage: true }, c)).toBe(0);
    expect(evaluateAmount(game.state, { excessDamage: true }, { ...c, excessDamage: 4 })).toBe(4);
    expect(
      evaluateAmount(
        game.state,
        { excessDamage: true },
        { ...c, eventExcessDamage: { p1: 5, p2: 1 } },
      ),
    ).toBe(5);
    expect(() =>
      evaluateAmount(game.state, { mightOf: { bound: "unit" } }, ctxFor(game)),
    ).toThrow();
  });

  it("compares Might and cost against a bound object and in conditions", () => {
    const firstMate = def("First Mate");
    const poro = def("Daring Poro");
    const mystic = def("Mystic Poro");
    const sergeant = def("Vanguard Sergeant");
    const flash = def("Flash");
    const game = makeGame(
      {
        p1: { base: [firstMate.id], hand: [flash.id] },
        p2: { base: [poro.id, mystic.id, sergeant.id] },
      },
      defsOf(firstMate, poro, mystic, sergeant, flash),
    );
    const [mateId] = namedIn(game, "p1", "base", firstMate.id);
    const [poroId] = namedIn(game, "p2", "base", poro.id);
    const [mysticId] = namedIn(game, "p2", "base", mystic.id);
    const [sergeantId] = namedIn(game, "p2", "base", sergeant.id);
    const [flashId] = namedIn(game, "p1", "hand", flash.id);
    const c = ctxFor(game, {
      source: mateId!,
      bindings: { unit: [mateId!], spell: [flashId!] },
    });
    const lighter = objectsMatching(
      game.state,
      { type: "unit", controller: "enemy", mightVsBound: { op: "lt", bound: { bound: "unit" } } },
      c,
    );
    expect(new Set(lighter)).toEqual(new Set([poroId, mysticId]));
    expect(lighter).not.toContain(sergeantId);

    const cheap = objectsMatching(
      game.state,
      { type: "unit", controller: "enemy", costVsBound: { op: "lte", bound: { bound: "spell" } } },
      c,
    );
    expect(new Set(cheap)).toEqual(new Set([poroId, mysticId]));
    expect(cheap).not.toContain(sergeantId);

    expect(
      evaluateCondition(
        game.state,
        {
          kind: "attributeCompare",
          left: { attribute: "might", of: "self" },
          op: "gt",
          right: { attribute: "might", of: { bound: "other" } },
        },
        ctxFor(game, { source: sergeantId!, bindings: { other: [mateId!] } }),
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        game.state,
        {
          kind: "attributeCompare",
          left: { attribute: "cost", of: { bound: "unit" } },
          op: "gt",
          right: 2,
        },
        ctxFor(game, { bindings: { unit: [sergeantId!] } }),
      ),
    ).toBe(true);
  });

  it("resolves dynamic modifyMight and setBaseMight in passive layers and updates immediately", () => {
    const probe: CardDefinition = {
      id: "layer-probe",
      name: "Layer Probe",
      type: "unit",
      domains: [],
      energyCost: 0,
      powerCost: [],
      might: 1,
      tags: [],
    };
    const gust = free("Gust");
    const script = {
      name: "Layer Probe",
      abilities: [
        {
          id: "baseFromPoints",
          kind: "passive",
          effects: [
            {
              affects: "self",
              op: { kind: "setBaseMight", value: { points: "you" } },
              duration: "whileSourceOnBoard",
            },
          ],
        },
        {
          id: "plusTrash",
          kind: "passive",
          effects: [
            {
              affects: "self",
              op: {
                kind: "modifyMight",
                amount: { countOf: { zone: "trash", controller: "friendly" } },
              },
              duration: "whileSourceOnBoard",
            },
          ],
        },
      ],
    };
    const game = makeGame(
      {
        p1: { base: [probe.id], mainDeck: [gust.id, gust.id, gust.id, gust.id] },
      },
      defsOf(probe, gust),
      [script],
    );
    const [unit] = namedIn(game, "p1", "base", probe.id);
    game.edit((draft) => {
      draft.players.p1.points = 5;
    });
    expect(mightOf(game, unit!)).toBe(5); // layer 2 replaces printed 1; layer 4 adds 0
    const trashIds = namedIn(game, "p1", "mainDeck", gust.id).slice(0, 2);
    game.edit((draft) => {
      for (const id of trashIds) moveCard(draft, id, { zone: "trash", seat: "p1" });
    });
    expect(mightOf(game, unit!)).toBe(7);
    game.edit((draft) => {
      draft.players.p1.points = 6;
    });
    expect(mightOf(game, unit!)).toBe(8);
  });

  it("snapshots a dynamic value at the start of resolution across the effect's steps", () => {
    const probe: CardDefinition = {
      id: "snapshot-probe",
      name: "Snapshot Probe",
      type: "spell",
      domains: [],
      energyCost: 0,
      powerCost: [],
      tags: [],
    };
    const sergeant = free("Vanguard Sergeant");
    const script = {
      name: "Snapshot Probe",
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
          {
            kind: "giveMight",
            target: { bound: "unit" },
            amount: 2,
            duration: "thisTurn",
          },
          {
            kind: "giveMight",
            target: { bound: "unit" },
            amount: { mightOf: { bound: "unit" } },
            duration: "thisTurn",
          },
        ],
      },
    };
    const game = makeGame(
      { p1: { hand: [probe.id], base: [sergeant.id] } },
      defsOf(probe, sergeant),
      [script],
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(probe.id);
    resolveAll(game);
    // 4 (snapshot) + 2 + 4 = 10, not 4 + 2 + 6 = 12.
    expect(mightOf(game, unit!)).toBe(10);
  });
});

describe("Alpha Strike", () => {
  const alpha = free("Alpha Strike");
  const sergeant = free("Vanguard Sergeant");
  const poro = free("Daring Poro");
  const mystic = free("Mystic Poro");
  const defs = defsOf(alpha, sergeant, poro, mystic);

  it("splits the chosen unit's Might among enemy units at battlefields and gains XP per kill", () => {
    const game = makeGame(
      {
        p1: { hand: [alpha.id], base: [sergeant.id] },
        p2: { base: [poro.id, poro.id, mystic.id] },
      },
      defs,
    );
    const [enemyA, enemyB] = namedIn(game, "p2", "base", poro.id);
    const [enemyC] = namedIn(game, "p2", "base", mystic.id);
    placeAt(game, 0, "p2", [enemyA!, enemyB!, enemyC!]);
    game.play(alpha.id);
    // The only friendly unit is chosen automatically; the split targets are chosen next.
    expect([...optionsOf(game)].sort()).toEqual([enemyA!, enemyB!, enemyC!].sort());
    game.decide([enemyA!, enemyB!]);
    game.passBoth();
    expect(game.state.pendingDecision).toMatchObject({
      kind: "distribute",
      params: { total: 4, minEach: 1 },
    });
    game.decide({ [enemyA!]: 2, [enemyB!]: 2 });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(0); // source unit survived
    expect(namedIn(game, "p1", "trash", alpha.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(2);
    expect(namedIn(game, "p2", "trash", mystic.id)).toHaveLength(0);
    expect(game.state.cards[enemyC!]!.damage).toBe(0);
    expect(game.state.players.p1.xp ?? 0).toBe(2);
  });

  it("counts only the units this kills when a target survives", () => {
    const game = makeGame(
      {
        p1: { hand: [alpha.id], base: [sergeant.id] },
        p2: { base: [poro.id, sergeant.id] },
      },
      defs,
    );
    const [enemyPoro] = namedIn(game, "p2", "base", poro.id);
    const [enemySergeant] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemyPoro!, enemySergeant!]);
    game.edit((draft) => {
      draft.cards[enemySergeant!]!.counters = { buff: 1 }; // Might 5 survives 2
    });
    game.play(alpha.id);
    game.decide([enemyPoro!, enemySergeant!]);
    game.passBoth();
    game.decide({ [enemyPoro!]: 2, [enemySergeant!]: 2 });
    resolveAll(game);
    expect(game.state.players.p1.xp ?? 0).toBe(1);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(0);
  });
});

describe("Deathgrip", () => {
  const grip = free("Deathgrip");
  const poro = free("Daring Poro");
  const sergeant = free("Vanguard Sergeant");
  const gust = free("Gust");
  const defs = defsOf(grip, poro, sergeant, gust);

  it("kills a chosen friendly unit, gives its snapshotted Might to another and draws 1", () => {
    const game = makeGame(
      {
        p1: { hand: [grip.id], base: [poro.id, sergeant.id], mainDeck: [gust.id, gust.id] },
      },
      defs,
    );
    const [killed] = namedIn(game, "p1", "base", poro.id);
    const [other] = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      draft.cards[killed!]!.counters = { buff: 1 }; // Might 2 + 1 = 3
    });
    game.play(grip.id);
    expect([...optionsOf(game)].sort()).toEqual([killed!, other!].sort());
    game.decide([killed!]);
    // "another friendly unit": only the other friendly unit is left, chosen automatically.
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(mightOf(game, other!)).toBe(7);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });
});

describe("Challenge", () => {
  const challenge = free("Challenge");
  const sergeant = free("Vanguard Sergeant");
  const officer = free("Petty Officer");
  const defs = defsOf(challenge, sergeant, officer);

  it("makes the chosen units deal damage equal to their Mights to each other", () => {
    const game = makeGame(
      {
        p1: { hand: [challenge.id], base: [sergeant.id] },
        p2: { base: [officer.id] },
      },
      defs,
    );
    const [enemy] = namedIn(game, "p2", "base", officer.id);
    game.play(challenge.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1); // 5 damage kills Might 4
    expect(game.state.cards[enemy!]!.damage).toBe(4);
    expect(namedIn(game, "p2", "trash", officer.id)).toHaveLength(0);
  });
});

describe("Caitlyn - Patrolling", () => {
  const caitlyn = free("Caitlyn - Patrolling");
  const poro = free("Daring Poro");
  const defs = defsOf(caitlyn, poro);

  it("deals her Might to a unit at a battlefield while at a battlefield", () => {
    const game = makeGame({ p1: { base: [caitlyn.id, poro.id] }, p2: { base: [poro.id] } }, defs);
    const [caitlynId] = namedIn(game, "p1", "base", caitlyn.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [caitlynId!]);
    placeAt(game, 0, "p2", [enemy!]);
    game.edit((draft) => {
      draft.cards[caitlynId!]!.counters = { buff: 1 }; // Might 4
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: caitlynId!,
      abilityId: "snipe",
    });
    expect(new Set(optionsOf(game))).toEqual(new Set([caitlynId!, enemy!]));
    game.decide([enemy!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(1);
    expect(game.state.cards[caitlynId!]!.exhausted).toBe(true);
  });

  it("cannot activate while she is not at a battlefield", () => {
    const game = makeGame({ p1: { base: [caitlyn.id, poro.id] }, p2: { base: [poro.id] } }, defs);
    const [caitlynId] = namedIn(game, "p1", "base", caitlyn.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p2", [enemy!]);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: caitlynId!,
          abilityId: "snipe",
        }),
      ).code,
    ).toBeDefined();
  });
});

describe("Riposte", () => {
  const riposte = free("Riposte");
  const incinerate = def("Incinerate");
  const poro = free("Daring Poro");
  const sergeant = free("Vanguard Sergeant");
  const defs = defsOf(riposte, incinerate, poro, sergeant);

  it("counters a spell and gives the chosen unit its Energy cost as Might", () => {
    const game = makeGame(
      {
        p1: { hand: [incinerate.id], base: [sergeant.id] },
        p2: { hand: [riposte.id], base: [poro.id] },
      },
      defs,
    );
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
    });
    const [sergeantId] = namedIn(game, "p1", "base", sergeant.id);
    const [poroId] = namedIn(game, "p2", "base", poro.id);
    placeAt(game, 0, "p1", [sergeantId!]);
    game.play(incinerate.id, { seat: "p1" });
    game.apply({ type: "passPriority", seat: "p1" });
    // The only friendly unit and the only spell are chosen automatically.
    game.play(riposte.id, { seat: "p2" });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", incinerate.id)).toHaveLength(1);
    expect(game.state.cards[sergeantId!]!.damage).toBe(0);
    expect(mightOf(game, poroId!)).toBe(4); // 2 printed + 2 Energy cost
  });
});

describe("Stormbringer", () => {
  const storm = free("Stormbringer");
  const sergeant = free("Vanguard Sergeant");
  const poro = free("Daring Poro");
  const mystic = free("Mystic Poro");
  const defs = defsOf(storm, sergeant, poro, mystic);

  it("deals the chosen unit's Might to enemies at a chosen battlefield and moves it there", () => {
    const game = makeGame(
      {
        p1: { hand: [storm.id], base: [sergeant.id] },
        p2: { base: [poro.id, mystic.id, poro.id, poro.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    const [enemyA, enemyB, away] = namedIn(game, "p2", "base", poro.id);
    const [enemyC] = namedIn(game, "p2", "base", mystic.id);
    placeAt(game, 0, "p2", [enemyA!, enemyB!, enemyC!]);
    placeAt(game, 1, "p2", [away!]);
    const field0 = game.state.battlefields[0]!.card;
    game.play(storm.id);
    expect([...optionsOf(game)].sort()).toEqual(
      [...game.state.battlefields.map((bf) => bf.card)].sort(),
    );
    game.decide([field0]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", poro.id)).toHaveLength(2);
    expect(namedIn(game, "p2", "trash", mystic.id)).toHaveLength(1);
    expect(game.state.battlefields[1]!.units).toEqual([away]);
    expect(game.state.battlefields[0]!.units).toContain(unit!);
  });
});

describe("Get Excited!", () => {
  const excited = free("Get Excited!");
  const incinerate = def("Incinerate");
  const sergeant = free("Vanguard Sergeant");
  const defs = defsOf(excited, incinerate, sergeant);

  it("discards a card and deals its Energy cost as damage", () => {
    const game = makeGame(
      {
        p1: { hand: [excited.id, incinerate.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [discarded] = namedIn(game, "p1", "hand", incinerate.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemy!]);
    game.play(excited.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        expect(decision.options).toContain(discarded!);
        return [discarded!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", incinerate.id)).toHaveLength(1);
    expect(game.state.cards[enemy!]!.damage).toBe(2); // Incinerate's Energy cost, ignoring its Power
  });
});

describe("Dr. Mundo - Expert", () => {
  const mundo = free("Dr. Mundo - Expert");
  const sergeant = free("Vanguard Sergeant");
  const gust = free("Gust");
  const defs = defsOf(mundo, sergeant, gust);

  it("increases his Might by the cards in your trash and updates immediately", () => {
    const game = makeGame({ p1: { base: [mundo.id, sergeant.id, sergeant.id] } }, defs);
    const [mundoId] = namedIn(game, "p1", "base", mundo.id);
    expect(mightOf(game, mundoId!)).toBe(6);
    const trashed = namedIn(game, "p1", "base", sergeant.id);
    game.edit((draft) => {
      for (const id of trashed) moveCard(draft, id, { zone: "trash", seat: "p1" });
    });
    expect(mightOf(game, mundoId!)).toBe(8);
    game.edit((draft) => {
      const first = draft.players.p1.trash[0]!;
      moveCard(draft, first, { zone: "hand", seat: "p1" });
    });
    expect(mightOf(game, mundoId!)).toBe(7);
  });

  it("recycles 3 from your trash at the start of your Beginning Phase", () => {
    const game = makeGame(
      {
        p1: {
          base: [mundo.id],
          mainDeck: Array<string>(8).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(8).fill(gust.id) },
      },
      defs,
    );
    game.edit((draft) => {
      draft.players.p1.trash = [];
    });
    const deckIds = namedIn(game, "p1", "mainDeck", gust.id);
    const toTrash = deckIds.slice(0, 4);
    game.edit((draft) => {
      for (const id of toTrash) moveCard(draft, id, { zone: "trash", seat: "p1" });
    });
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as readonly string[];
        expect(options).toHaveLength(4);
        return options.slice(0, 3);
      }
      if (decision.kind === "orderItems") return [...(decision.options as readonly string[])];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    // 8 - 4 moved to trash + 3 recycled - 1 drawn at the start of the turn.
    expect(namedIn(game, "p1", "mainDeck", gust.id)).toHaveLength(6);
  });
});

describe("Stare Down", () => {
  const stare = free("Stare Down");
  const poro = free("Daring Poro");
  const mystic = free("Mystic Poro");
  const paws = free("Steel Paws");
  const defs = defsOf(stare, poro, mystic, paws);

  it("moves enemy units with less Might than the chosen unit to their base and gains 1 XP", () => {
    const game = makeGame(
      {
        p1: { hand: [stare.id], base: [poro.id] },
        p2: { base: [mystic.id, paws.id, paws.id] },
      },
      defs,
    );
    const [equal] = namedIn(game, "p2", "base", mystic.id);
    const lighter = namedIn(game, "p2", "base", paws.id);
    const field0 = game.state.battlefields[0]!.card;
    placeAt(game, 0, "p2", [equal!, ...lighter]);
    game.play(stare.id);
    // The only friendly unit is chosen automatically; pick the battlefield next.
    expect(optionsOf(game)).toContain(field0);
    game.decide([field0]);
    resolveAll(game);
    expect(game.state.battlefields[0]!.units).toEqual([equal]);
    expect(new Set(namedIn(game, "p2", "base", paws.id))).toEqual(new Set(lighter));
    expect(game.state.players.p1.xp ?? 0).toBe(1);
  });
});

describe("deterministic replay", () => {
  it("reproduces the same hash for the same intents across the new cards", () => {
    const alpha = free("Alpha Strike");
    const grip = free("Deathgrip");
    const poro = free("Daring Poro");
    const sergeant = free("Vanguard Sergeant");
    const gust = free("Gust");
    const defs = defsOf(alpha, grip, poro, sergeant, gust);
    const run = () => {
      const game = makeGame(
        {
          p1: {
            hand: [alpha.id, grip.id],
            base: [sergeant.id, poro.id],
            mainDeck: [gust.id, gust.id],
          },
          p2: { base: [poro.id, poro.id] },
        },
        defs,
      );
      const [unit] = namedIn(game, "p1", "base", sergeant.id);
      const [sacrifice] = namedIn(game, "p1", "base", poro.id);
      const [enemyA, enemyB] = namedIn(game, "p2", "base", poro.id);
      placeAt(game, 0, "p2", [enemyA!, enemyB!]);
      game.play(alpha.id);
      game.decide([unit!]);
      game.decide([enemyA!, enemyB!]);
      game.passBoth();
      game.decide({ [enemyA!]: 2, [enemyB!]: 2 });
      resolveAll(game);
      game.play(grip.id);
      game.decide([sacrifice!]);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
