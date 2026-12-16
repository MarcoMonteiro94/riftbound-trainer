import { describe, expect, it } from "vitest";
import {
  defsOf,
  dummy,
  free,
  makeGame,
  mightOf,
  namedIn,
  resolveAll,
  setPool,
  spellDef,
} from "./helpers";

const mel = free("Mel - Newly Awakened");
const poro = free("Daring Poro");

const ping = spellDef("ping-spell", "Ping Spell");
const pingScript = {
  name: "Ping Spell",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "deal", target: { bound: "unit" }, amount: 1 },
    ],
  },
};
const counterSpell = spellDef("counter-spell", "Counter Spell");
const counterScript = {
  name: "Counter Spell",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "spell" }, count: { exact: 1 }, bind: "spell" },
      { kind: "counter", target: { bound: "spell" } },
    ],
  },
};
const counterAbilitySpell = spellDef("counter-ability", "Counter Ability");
const counterAbilityScript = {
  name: "Counter Ability",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "ability" }, count: { exact: 1 }, bind: "ability" },
      { kind: "counter", target: { bound: "ability" } },
    ],
  },
};
const minusChosen = spellDef("minus-chosen", "Minus Chosen");
const minusChosenScript = {
  name: "Minus Chosen",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "giveMight", target: { bound: "unit" }, amount: -2, duration: "thisTurn" },
    ],
  },
};
const minusAll = spellDef("minus-all", "Minus All");
const minusAllScript = {
  name: "Minus All",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "giveMight",
        target: { type: "unit", controller: "enemy" },
        amount: -2,
        duration: "thisTurn",
      },
    ],
  },
};
const stopper = spellDef("minus-stopper", "Minus Stopper");
const stopperScript = {
  name: "Minus Stopper",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "giveMight", target: { bound: "unit" }, amount: -1, duration: "thisTurn", min: 1 },
    ],
  },
};
const plusChosen = spellDef("plus-chosen", "Plus Chosen");
const plusChosenScript = {
  name: "Plus Chosen",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "giveMight", target: { bound: "unit" }, amount: 2, duration: "thisTurn" },
    ],
  },
};
const abilityUnit = dummy("minus-ability-unit", 2);
const abilityScript = {
  name: abilityUnit.name,
  abilities: [
    {
      id: "gainPointAbility",
      kind: "activated",
      cost: {},
      effect: { kind: "gainPoint", amount: 1 },
    },
    {
      id: "minusAbility",
      kind: "activated",
      cost: {},
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "giveMight", target: { bound: "unit" }, amount: -2, duration: "thisTurn" },
        ],
      },
    },
  ],
};

const defs = defsOf(
  mel,
  poro,
  ping,
  counterSpell,
  counterAbilitySpell,
  minusChosen,
  minusAll,
  stopper,
  plusChosen,
  abilityUnit,
);
const scripts = [
  pingScript,
  counterScript,
  counterAbilityScript,
  minusChosenScript,
  minusAllScript,
  stopperScript,
  plusChosenScript,
  abilityScript,
];

describe("Mel - Newly Awakened: draw on play, Empower 3, uncounterable, extra -1 Might on chosen units", () => {
  it("draws 1 when played and empowers for 3 Energy", () => {
    const game = makeGame(
      { p1: { hand: [mel.id], mainDeck: Array<string>(4).fill(poro.id) } },
      defs,
      scripts,
    );
    setPool(game, 3);
    game.play(mel.id);
    resolveAll(game);
    const [melId] = namedIn(game, "p1", "base", mel.id);
    expect(melId).toBeDefined();
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(game.state.cards[melId!]!.empowered).not.toBe(true);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: melId!,
      abilityId: "kw:empower:0",
    });
    resolveAll(game);
    expect(game.state.cards[melId!]!.empowered).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("an empowered Mel makes its controller's spells and abilities uncounterable", () => {
    const spellGame = makeGame(
      {
        p1: { base: [mel.id], hand: [ping.id] },
        p2: { base: [poro.id], hand: [counterSpell.id] },
      },
      defs,
      scripts,
    );
    const [melId] = namedIn(spellGame, "p1", "base", mel.id);
    const [enemy] = namedIn(spellGame, "p2", "base", poro.id);
    spellGame.edit((draft) => {
      draft.cards[melId!]!.empowered = true;
    });
    spellGame.play(ping.id);
    if (spellGame.state.pendingDecision?.kind === "chooseObjects") spellGame.decide([enemy!]);
    spellGame.apply({ type: "passPriority", seat: "p1" });
    spellGame.play(counterSpell.id, { seat: "p2" });
    if (spellGame.state.pendingDecision?.kind === "chooseObjects")
      spellGame.decide([namedIn(spellGame, "p1", "trash", ping.id)[0] ?? "none"]);
    resolveAll(spellGame);
    // Find the ping card on chain/trash: the spell resolved, so the unit took 1.
    expect(spellGame.state.cards[enemy!]!.damage).toBe(1);

    const abilityGame = makeGame(
      {
        p1: { base: [mel.id, abilityUnit.id] },
        p2: { base: [poro.id], hand: [counterAbilitySpell.id] },
      },
      defs,
      scripts,
    );
    const [abilityMel] = namedIn(abilityGame, "p1", "base", mel.id);
    const [caster] = namedIn(abilityGame, "p1", "base", abilityUnit.id);
    abilityGame.edit((draft) => {
      draft.cards[abilityMel!]!.empowered = true;
    });
    abilityGame.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: caster!,
      abilityId: "gainPointAbility",
    });
    abilityGame.apply({ type: "passPriority", seat: "p1" });
    abilityGame.play(counterAbilitySpell.id, { seat: "p2" });
    if (abilityGame.state.pendingDecision?.kind === "chooseObjects") {
      abilityGame.decide([abilityGame.state.pendingDecision.options[0] as string]);
    }
    resolveAll(abilityGame);
    expect(abilityGame.state.players.p1.points).toBe(1);
  });

  it("an unempowered Mel does not make spells uncounterable", () => {
    const game = makeGame(
      {
        p1: { base: [mel.id], hand: [ping.id] },
        p2: { base: [poro.id], hand: [counterSpell.id] },
      },
      defs,
      scripts,
    );
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    game.play(ping.id);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([enemy!]);
    game.apply({ type: "passPriority", seat: "p1" });
    game.play(counterSpell.id, { seat: "p2" });
    if (game.state.pendingDecision?.kind === "chooseObjects") {
      game.decide([game.state.pendingDecision.options[0] as string]);
    }
    resolveAll(game);
    expect(game.state.cards[enemy!]!.damage).toBe(0);
  });

  it("adds -1 Might only to the unit chosen by a spell or ability its controller controls", () => {
    const enemy = dummy("enemy-10", 10);
    const enemy2 = dummy("enemy-11", 10);
    const localDefs = defsOf(mel, enemy, enemy2, minusChosen, minusAll, stopper, plusChosen, poro);
    const game = makeGame(
      {
        p1: { base: [mel.id], hand: [minusChosen.id] },
        p2: { base: [enemy.id] },
      },
      localDefs,
      scripts,
    );
    const [melId] = namedIn(game, "p1", "base", mel.id);
    const [target] = namedIn(game, "p2", "base", enemy.id);
    game.edit((draft) => {
      draft.cards[melId!]!.empowered = true;
    });
    game.play(minusChosen.id);
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target!]);
    resolveAll(game);
    expect(mightOf(game, target!)).toBe(7);

    // Moonfall-style: only the chosen unit gets the extra -1, not the other enemy.
    const aoe = makeGame(
      {
        p1: { base: [mel.id], hand: [minusAll.id] },
        p2: { base: [enemy.id, enemy2.id] },
      },
      localDefs,
      scripts,
    );
    const [aoeMel] = namedIn(aoe, "p1", "base", mel.id);
    const [aoeTarget] = namedIn(aoe, "p2", "base", enemy.id);
    const [aoeOther] = namedIn(aoe, "p2", "base", enemy2.id);
    aoe.edit((draft) => {
      draft.cards[aoeMel!]!.empowered = true;
    });
    aoe.play(minusAll.id);
    if (aoe.state.pendingDecision?.kind === "chooseObjects") aoe.decide([aoeTarget!]);
    resolveAll(aoe);
    expect(mightOf(aoe, aoeTarget!)).toBe(7);
    expect(mightOf(aoe, aoeOther!)).toBe(8);

    // Min is preserved with Stupefy-like text.
    const low = dummy("enemy-low", 2);
    const floorDefs = defsOf(mel, low, stopper);
    const floor = makeGame(
      {
        p1: { base: [mel.id], hand: [stopper.id] },
        p2: { base: [low.id] },
      },
      floorDefs,
      scripts,
    );
    const [floorMel] = namedIn(floor, "p1", "base", mel.id);
    const [floorTarget] = namedIn(floor, "p2", "base", low.id);
    floor.edit((draft) => {
      draft.cards[floorMel!]!.empowered = true;
    });
    floor.play(stopper.id);
    if (floor.state.pendingDecision?.kind === "chooseObjects") floor.decide([floorTarget!]);
    resolveAll(floor);
    expect(mightOf(floor, floorTarget!)).toBe(1);

    // Positive might is not modified.
    const positive = makeGame(
      {
        p1: { base: [mel.id], hand: [plusChosen.id] },
        p2: { base: [enemy.id] },
      },
      localDefs,
      scripts,
    );
    const [posMel] = namedIn(positive, "p1", "base", mel.id);
    const [posTarget] = namedIn(positive, "p2", "base", enemy.id);
    positive.edit((draft) => {
      draft.cards[posMel!]!.empowered = true;
    });
    positive.play(plusChosen.id);
    if (positive.state.pendingDecision?.kind === "chooseObjects") positive.decide([posTarget!]);
    resolveAll(positive);
    expect(mightOf(positive, posTarget!)).toBe(12);
  });

  it("adds -1 Might to an ability its controller controls when it chooses the unit", () => {
    const enemy = dummy("enemy-10", 10);
    const localDefs = defsOf(mel, abilityUnit, enemy);
    const game = makeGame(
      {
        p1: { base: [mel.id, abilityUnit.id] },
        p2: { base: [enemy.id] },
      },
      localDefs,
      scripts,
    );
    const [melId] = namedIn(game, "p1", "base", mel.id);
    const [caster] = namedIn(game, "p1", "base", abilityUnit.id);
    const [target] = namedIn(game, "p2", "base", enemy.id);
    game.edit((draft) => {
      draft.cards[melId!]!.empowered = true;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: caster!,
      abilityId: "minusAbility",
    });
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target!]);
    resolveAll(game);
    expect(mightOf(game, target!)).toBe(7);
  });

  it("does not modify an enemy spell's -Might", () => {
    const enemy = dummy("enemy-10", 10);
    const enemySpell = spellDef("minus-any", "Minus Any");
    const enemySpellScript = {
      name: "Minus Any",
      abilities: [],
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "giveMight", target: { bound: "unit" }, amount: -2, duration: "thisTurn" },
        ],
      },
    };
    const localDefs = defsOf(mel, enemy, enemySpell);
    const game = makeGame(
      {
        p1: { base: [mel.id] },
        p2: { base: [enemy.id], hand: [enemySpell.id] },
      },
      localDefs,
      [enemySpellScript],
    );
    const [melId] = namedIn(game, "p1", "base", mel.id);
    const [target] = namedIn(game, "p2", "base", enemy.id);
    game.edit((draft) => {
      draft.cards[melId!]!.empowered = true;
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(enemySpell.id, { seat: "p2" });
    if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target!]);
    resolveAll(game);
    expect(mightOf(game, target!)).toBe(8);
  });
});
