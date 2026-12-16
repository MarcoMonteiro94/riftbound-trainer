import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  dummy,
  free,
  makeGame,
  mightOf,
  namedIn,
  resolveAll,
  setPool,
  settle,
  spellDef,
  type Game,
} from "./helpers";

const gangplank = free("Gangplank - Naval");
const poro = free("Daring Poro");
const allyUnit = dummy("gp-ally", 4);

const stunSpell = spellDef("stun-one", "Stun One");
const stunScript = {
  name: "Stun One",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "stun", target: { bound: "unit" } },
    ],
  },
};
const stunAllSpell = spellDef("stun-all", "Stun All");
const stunAllScript = {
  name: "Stun All",
  abilities: [],
  effect: { kind: "stun", target: { type: "unit", controller: "enemy" } },
};
const returnSpell = spellDef("return-one", "Return One");
const returnScript = {
  name: "Return One",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "returnToHand", target: { bound: "unit" } },
    ],
  },
};
const minusSpell = spellDef("minus-one", "Minus One");
const minusScript = {
  name: "Minus One",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "giveMight", target: { bound: "unit" }, amount: -2, duration: "thisTurn" },
    ],
  },
};
const minusAllSpell = spellDef("minus-all", "Minus All");
const minusAllScript = {
  name: "Minus All",
  abilities: [],
  effect: {
    kind: "giveMight",
    target: { type: "unit", controller: "enemy" },
    amount: -2,
    duration: "thisTurn",
  },
};
const plusSpell = spellDef("plus-one", "Plus One");
const plusScript = {
  name: "Plus One",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "giveMight", target: { bound: "unit" }, amount: 2, duration: "thisTurn" },
    ],
  },
};
const triggerUnit = dummy("stun-trigger-unit", 2);
const triggerScript = {
  name: triggerUnit.name,
  abilities: [
    {
      id: "stunPlayedUnit",
      kind: "triggered",
      trigger: { event: "cardPlayed", player: "opponent", filter: { type: "unit" } },
      effect: { kind: "stun", target: { bound: "it" } },
    },
  ],
};
const abilityUnit = dummy("stun-ability-unit", 2);
const abilityScript = {
  name: abilityUnit.name,
  abilities: [
    {
      id: "stunTarget",
      kind: "activated",
      cost: {},
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "stun", target: { bound: "unit" } },
        ],
      },
    },
  ],
};

const defs = defsOf(
  gangplank,
  poro,
  allyUnit,
  stunSpell,
  stunAllSpell,
  returnSpell,
  minusSpell,
  minusAllSpell,
  plusSpell,
  abilityUnit,
  triggerUnit,
);
const scripts = [
  stunScript,
  stunAllScript,
  returnScript,
  minusScript,
  minusAllScript,
  plusScript,
  abilityScript,
  triggerScript,
];

function stage(options: { empowered?: boolean; spell?: string; extraBase?: string[] } = {}) {
  const spell = options.spell ?? minusSpell.id;
  const game = makeGame(
    {
      p1: { base: [gangplank.id, allyUnit.id, ...(options.extraBase ?? [])] },
      p2: { hand: [spell], base: [poro.id] },
    },
    defs,
    scripts,
  );
  const [gp] = namedIn(game, "p1", "base", gangplank.id);
  const [ally] = namedIn(game, "p1", "base", allyUnit.id);
  if (options.empowered) {
    game.edit((draft) => {
      draft.cards[gp!]!.empowered = true;
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
  } else {
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
  }
  return { game, gp: gp!, ally: ally! };
}

function chooseAndResolve(game: Game, target: string) {
  if (game.state.pendingDecision?.kind === "chooseObjects") game.decide([target]);
  resolveAll(game);
}

describe("Gangplank - Naval: Empower and replace choosing stun, -Might or return to hand with +3 Might this turn", () => {
  it("is registered with Empower body body and three empowered replacements", () => {
    const keywords = CARD_SCRIPTS["Gangplank - Naval"]!.keywords!;
    expect(keywords[0]).toEqual({ id: "empower", value: { power: ["body", "body"] } });
    expect(keywords.filter((keyword) => keyword.id === "empowered")).toHaveLength(3);
  });

  it("empowers for two body Runes", () => {
    const game = makeGame({ p1: { base: [gangplank.id] } }, defs, scripts);
    const [gp] = namedIn(game, "p1", "base", gangplank.id);
    setPool(game, 0, { body: 2 });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gp!,
      abilityId: "kw:empower:0",
    });
    resolveAll(game);
    expect(game.state.cards[gp!]!.empowered).toBe(true);
    expect(game.state.runePools.p1.power.body ?? 0).toBe(0);
  });

  it("an empowered Gangplank replaces a chosen stun with +3 Might this turn", () => {
    const { game, gp } = stage({ empowered: true, spell: stunSpell.id });
    game.play(stunSpell.id, { seat: "p2" });
    chooseAndResolve(game, gp);
    expect(game.state.cards[gp]!.stunned).toBeUndefined();
    expect(mightOf(game, gp)).toBe(9);
  });

  it("unempowered or non-choosing stuns go through normally", () => {
    const unempowered = stage({ spell: stunSpell.id });
    unempowered.game.play(stunSpell.id, { seat: "p2" });
    chooseAndResolve(unempowered.game, unempowered.gp);
    expect(unempowered.game.state.cards[unempowered.gp]!.stunned).toBe(true);

    const all = stage({ empowered: true, spell: stunAllSpell.id });
    all.game.play(stunAllSpell.id, { seat: "p2" });
    resolveAll(all.game);
    expect(all.game.state.cards[all.gp]!.stunned).toBe(true);
    expect(mightOf(all.game, all.gp)).toBe(6);
  });

  it("replaces a return to hand that chose him with +3 Might this turn, staying on board", () => {
    const { game, gp } = stage({ empowered: true, spell: returnSpell.id });
    game.play(returnSpell.id, { seat: "p2" });
    chooseAndResolve(game, gp);
    expect(namedIn(game, "p1", "base", gangplank.id)).toContain(gp);
    expect(namedIn(game, "p1", "hand", gangplank.id)).toHaveLength(0);
    expect(mightOf(game, gp)).toBe(9);
  });

  it("replaces a chosen -Might with +3 Might this turn, but ignores non-choosing or positive changes", () => {
    const chosenMinus = stage({ empowered: true, spell: minusSpell.id });
    chosenMinus.game.play(minusSpell.id, { seat: "p2" });
    chooseAndResolve(chosenMinus.game, chosenMinus.gp);
    expect(mightOf(chosenMinus.game, chosenMinus.gp)).toBe(9);

    const allMinus = stage({ empowered: true, spell: minusAllSpell.id });
    allMinus.game.play(minusAllSpell.id, { seat: "p2" });
    resolveAll(allMinus.game);
    expect(mightOf(allMinus.game, allMinus.gp)).toBe(4);

    const positive = stage({ empowered: true, spell: plusSpell.id });
    positive.game.play(plusSpell.id, { seat: "p2" });
    chooseAndResolve(positive.game, positive.gp);
    expect(mightOf(positive.game, positive.gp)).toBe(8);
  });

  it("only replaces events aimed at Gangplank, not a spell choosing another unit", () => {
    const { game, gp, ally } = stage({ empowered: true, spell: minusSpell.id });
    game.play(minusSpell.id, { seat: "p2" });
    chooseAndResolve(game, ally);
    expect(mightOf(game, gp)).toBe(6);
    expect(mightOf(game, ally)).toBe(2);
  });

  it("also replaces a chosen stun from an enemy ability", () => {
    const game = makeGame(
      {
        p1: { base: [gangplank.id] },
        p2: { base: [abilityUnit.id] },
      },
      defs,
      scripts,
    );
    const [gp] = namedIn(game, "p1", "base", gangplank.id);
    const [caster] = namedIn(game, "p2", "base", abilityUnit.id);
    game.edit((draft) => {
      draft.cards[gp!]!.empowered = true;
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.apply({
      type: "activateAbility",
      seat: "p2",
      sourceId: caster!,
      abilityId: "stunTarget",
    });
    chooseAndResolve(game, gp!);
    expect(game.state.cards[gp!]!.stunned).toBeUndefined();
    expect(mightOf(game, gp!)).toBe(9);
  });

  it("does not replace a triggered ability that binds its subject as 'it' without choosing it", () => {
    const game = makeGame(
      {
        p1: { hand: [gangplank.id] },
        p2: { base: [triggerUnit.id] },
      },
      defs,
      scripts,
    );
    game.play(gangplank.id);
    settle(game);
    const [gp] = namedIn(game, "p1", "base", gangplank.id);
    game.edit((draft) => {
      draft.cards[gp!]!.empowered = true;
    });
    resolveAll(game);
    expect(game.state.cards[gp!]!.stunned).toBe(true);
    expect(mightOf(game, gp!)).toBe(6);
  });
});
