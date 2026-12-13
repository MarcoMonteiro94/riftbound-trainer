import { describe, expect, it } from "vitest";
import {
  hashState,
  moveCard,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type KeywordInstance,
  type Seat,
} from "@/lib/sim/engine";
import { scenario } from "./harness";

/* ---------------------------------------------------------------- */
/*  Cards                                                           */
/* ---------------------------------------------------------------- */

const unit = (
  id: string,
  might: number,
  keywords: readonly KeywordInstance[] = [],
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
  keywords,
});

const spell = (id: string): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
});

/** "[Deathknell] — Draw 1." */
const DRAW_ON_DEATH: KeywordInstance = {
  id: "deathknell",
  ability: {
    id: "dk",
    kind: "triggered",
    trigger: { event: "unitKilled", filter: { self: true } },
    effect: { kind: "draw", amount: 1 },
  },
};

const DEFS: CardDefinitionMap = {
  three: unit("three", 3),
  four: unit("four", 4),
  fragile: unit("fragile", 1, [DRAW_ON_DEATH]),
  gear: {
    id: "gear",
    name: "gear",
    type: "gear",
    domains: [],
    energyCost: 0,
    powerCost: [],
    tags: ["Equipment"],
  },
  execute: spell("execute"),
  strike: spell("strike"),
  boosted: spell("boosted"),
  empty: spell("empty"),
  five: unit("five", 5),
  annie: {
    ...unit("annie", 3),
    abilities: [
      {
        id: "bonus",
        kind: "passive",
        effects: [
          {
            affects: { player: "you" },
            op: { kind: "bonusDamage", amount: 1 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    ],
  },
  volley: spell("volley"),
  ward: spell("ward"),
  relocate: spell("relocate"),
  steal: spell("steal"),
  heal: spell("heal"),
  recall: spell("recall"),
  point: spell("point"),
};

const AT_BATTLEFIELD = { type: "unit", location: "battlefield" } as const;
const choose = (bind: string, filter: object = { type: "unit" }) => ({
  kind: "choose",
  filter,
  count: { exact: 1 },
  bind,
});

const SCRIPTS = [
  // "Kill a unit."
  {
    name: "execute",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [choose("t"), { kind: "kill", target: { bound: "t" } }],
    },
  },
  // "Deal 3 to a unit at a battlefield."
  {
    name: "strike",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        choose("t", AT_BATTLEFIELD),
        { kind: "deal", target: { bound: "t" }, amount: 3, bind: "hit" },
      ],
    },
  },
  // "Deal 3, with 1 Bonus Damage, to a unit at a battlefield."
  {
    name: "boosted",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        choose("t", AT_BATTLEFIELD),
        { kind: "deal", target: { bound: "t" }, amount: 3, bonus: 1 },
      ],
    },
  },
  // "Deal 0 to a unit at a battlefield."
  {
    name: "empty",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [choose("t", AT_BATTLEFIELD), { kind: "deal", target: { bound: "t" }, amount: 0 }],
    },
  },
  // "Deal 3 split among up to 3 units."
  {
    name: "volley",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        { kind: "split", filter: { type: "unit" }, total: 3, upTo: 3, bind: "t" },
        { kind: "deal", split: { bound: "t" } },
      ],
    },
  },
  // "Prevent the next 2 damage to a unit this turn."
  {
    name: "ward",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [choose("t"), { kind: "prevent", target: { bound: "t" }, amount: 2 }],
    },
  },
  // "Move a unit to a battlefield."
  {
    name: "relocate",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        choose("u"),
        choose("b", { type: "battlefield" }),
        { kind: "move", units: { bound: "u" }, to: { bound: "b" } },
      ],
    },
  },
  // "Gain control of a unit."
  {
    name: "steal",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        choose("t", { type: "unit", controller: "enemy" }),
        { kind: "gainControl", target: { bound: "t" } },
      ],
    },
  },
  // "Heal a unit."
  {
    name: "heal",
    abilities: [],
    effect: { kind: "sequence", steps: [choose("t"), { kind: "heal", target: { bound: "t" } }] },
  },
  // "Recall a unit."
  {
    name: "recall",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [choose("t"), { kind: "recall", target: { bound: "t" } }],
    },
  },
  // "Gain 2 points."
  { name: "point", abilities: [], effect: { kind: "gainPoint", amount: 2 } },
];

type Game = ReturnType<typeof makeGame>;

function makeGame(setup: Parameters<typeof scenario>[0]) {
  return scenario(setup, DEFS, SCRIPTS);
}

const baseOf = (game: Game, seat: Seat) => game.state.players[seat].base;
const toBattlefield = (game: Game, id: CardInstanceId, index = 0) =>
  game.edit((draft) => {
    moveCard(draft, id, { zone: "battlefield", battlefield: index, slot: "units" });
  });
const damageOf = (game: Game, id: CardInstanceId) => game.state.cards[id]!.damage;
const where = (state: GameState, id: CardInstanceId) => state.cards[id]?.defId;

/** Plays `spell`, picks the answer of each pending decision in order, and lets it resolve. */
function cast(game: Game, defId: string, answers: unknown[] = []) {
  game.play(defId);
  for (const answer of answers) game.decide(answer);
  game.passBoth();
}

/* ---------------------------------------------------------------- */

describe("kill (429)", () => {
  it("a spell kills the unit through killUnits and its Deathknell triggers", () => {
    const game = makeGame({
      p1: { hand: ["execute"] },
      p2: { base: ["fragile"], mainDeck: ["three"] },
    });
    const victim = baseOf(game, "p2")[0]!;
    cast(game, "execute");
    expect(game.state.cards[victim]).toBeUndefined();
    expect(game.state.players.p2.trash.map((id) => where(game.state, id))).toEqual(["fragile"]);
    // 808.1.c: the trigger of the dead unit waits on the chain, controlled by its controller (p2).
    expect(game.state.chain.items).toMatchObject([
      { origin: "triggered", controller: "p2", abilityId: "kw:deathknell:0" },
    ]);
    game.passBoth();
    expect(game.state.players.p2.hand.map((id) => where(game.state, id))).toEqual(["three"]);
  });
});

describe("deal (418, 142.4)", () => {
  it("deals 3 to a unit at a battlefield and a lethal hit kills it in the Cleanup", () => {
    const game = makeGame({ p1: { hand: ["strike"] }, p2: { base: ["three", "four"] } });
    const [lethal, survivor] = baseOf(game, "p2");
    toBattlefield(game, lethal!);
    cast(game, "strike");
    expect(game.state.cards[lethal!]).toBeUndefined();
    expect(game.state.players.p2.trash.map((id) => where(game.state, id))).toEqual(["three"]);
    expect(damageOf(game, survivor!)).toBe(0);
  });

  it("marks the damage and leaves a unit that survives it on the board", () => {
    const game = makeGame({ p1: { hand: ["strike"] }, p2: { base: ["four"] } });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "strike");
    expect(damageOf(game, target)).toBe(3);
    expect(game.state.battlefields[0]!.units).toEqual([target]);
  });

  it("with 3 units for 3 damage each gets 1: only one legal division, taken for the player", () => {
    const game = makeGame({ p1: { hand: ["volley"] }, p2: { base: ["four", "four", "four"] } });
    const targets = baseOf(game, "p2");
    game.play("volley");
    game.decide(targets);
    game.passBoth();
    expect(game.state.pendingDecision).toBeNull();
    expect(targets.map((id) => damageOf(game, id))).toEqual([1, 1, 1]);
  });

  it("an uneven division deals each unit its share", () => {
    const game = makeGame({ p1: { hand: ["volley"] }, p2: { base: ["four", "four"] } });
    const [a, b] = baseOf(game, "p2");
    game.play("volley");
    game.decide([a, b]);
    game.passBoth();
    expect(game.state.pendingDecision).toMatchObject({ kind: "distribute" });
    game.decide({ [a!]: 2, [b!]: 1 });
    expect([damageOf(game, a!), damageOf(game, b!)]).toEqual([2, 1]);
  });
});

describe("prevent (438)", () => {
  it("prevents the next 2 damage to a unit this turn: a deal of 3 becomes 1", () => {
    const game = makeGame({ p1: { hand: ["ward", "strike"] }, p2: { base: ["four"] } });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "ward");
    expect(game.state.replacements).toHaveLength(1);
    cast(game, "strike");
    expect(damageOf(game, target)).toBe(1);
    // 438.3.a: the Prevent Value was used up, so the effect is gone.
    expect(game.state.replacements).toEqual([]);
  });

  it("a Prevent that is not used up keeps the rest of its value (438.3.b)", () => {
    const game = makeGame({ p1: { hand: ["ward", "strike"] }, p2: { base: ["four"] } });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "ward");
    game.edit((draft) => {
      draft.replacements[0]!.prevent!.remaining = 5;
    });
    cast(game, "strike");
    // All 3 were prevented, so no damage was dealt at all (438.4).
    expect(damageOf(game, target)).toBe(0);
    expect(game.state.replacements[0]!.prevent!.remaining).toBe(2);
  });
});

describe("Bonus Damage (712–715)", () => {
  it("a deal of its own Bonus Damage adds to the amount", () => {
    const game = makeGame({ p1: { hand: ["boosted"] }, p2: { base: ["five"] } });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "boosted");
    expect(damageOf(game, target)).toBe(4);
  });

  it("the controller's Bonus Damage effect adds to each deal, to each target on its own (715.2)", () => {
    const game = makeGame({
      p1: { hand: ["strike"], base: ["annie"] },
      p2: { base: ["five"] },
    });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "strike");
    expect(damageOf(game, target)).toBe(4);
  });

  it("the opponent's spells get nothing from it", () => {
    const game = makeGame({
      p1: { hand: ["strike"] },
      p2: { base: ["five", "annie"] },
    });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "strike");
    expect(damageOf(game, target)).toBe(3);
  });

  it("Prevent includes the Bonus Damage when it reduces the damage (715.4.a)", () => {
    const game = makeGame({
      p1: { hand: ["ward", "strike"], base: ["annie"] },
      p2: { base: ["five"] },
    });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "ward", [[target]]);
    game.edit((draft) => {
      draft.replacements[0]!.prevent!.remaining = 3;
    });
    cast(game, "strike");
    // 3 + 1 Bonus - 3 prevented.
    expect(damageOf(game, target)).toBe(1);
  });

  it("no Bonus Damage when the deal deals no damage (715.4)", () => {
    const game = makeGame({
      p1: { hand: ["empty"], base: ["annie"] },
      p2: { base: ["five"] },
    });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "empty");
    expect(damageOf(game, target)).toBe(0);
  });
});

describe("the same game twice", () => {
  it("is the same state: nothing in the bridge reads a clock or a random number", () => {
    const run = () => {
      const game = makeGame({
        p1: { hand: ["ward", "strike", "volley"], base: ["annie"] },
        p2: { base: ["five", "four"] },
      });
      const [first, second] = baseOf(game, "p2");
      toBattlefield(game, first!);
      cast(game, "ward", [[first]]);
      cast(game, "strike");
      game.play("volley");
      game.decide([first, second]);
      game.passBoth();
      game.decide({ [first!]: 2, [second!]: 2 });
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});

describe("move (421, 447–455)", () => {
  it("moves the unit to the chosen battlefield through moveUnits and its attachment goes along (718.5.c)", () => {
    const game = makeGame({ p1: { hand: ["relocate"], base: ["three", "gear"] } });
    const [moving, gear] = baseOf(game, "p1");
    game.edit((draft) => {
      draft.cards[gear!]!.attachedTo = moving;
      draft.cards[moving!]!.attachments = [gear!];
    });
    const destination = game.state.battlefields[1]!.card;
    game.play("relocate");
    game.decide([destination]);
    game.passBoth();
    expect(game.state.battlefields[1]!.units).toEqual([moving]);
    expect(game.state.battlefields[1]!.gear).toEqual([gear]);
    expect(baseOf(game, "p1")).toEqual([]);
    expect(game.state.cards[gear!]!.attachedTo).toBe(moving);
  });
});

describe("gainControl (191), heal (419), recall (459), gainPoint (194)", () => {
  it("gains control of an enemy unit and Cleanup puts it back where it can be (323.6)", () => {
    const game = makeGame({ p1: { hand: ["steal"] }, p2: { base: ["three"] } });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "steal");
    expect(game.state.cards[target]!.controller).toBe("p1");
    expect(game.state.battlefields[0]!.units).toEqual([target]);
  });

  it("a unit taken from the enemy Base is left in your Base, where its controller's units are (323.6)", () => {
    const game = makeGame({ p1: { hand: ["steal"] }, p2: { base: ["three"] } });
    const target = baseOf(game, "p2")[0]!;
    cast(game, "steal");
    expect(game.state.cards[target]!.controller).toBe("p1");
    expect(baseOf(game, "p2")).toEqual([]);
    expect(baseOf(game, "p1")).toContain(target);
  });

  it("heals all the damage of a unit", () => {
    const game = makeGame({ p1: { hand: ["heal"] }, p2: { base: ["four"] } });
    const target = baseOf(game, "p2")[0]!;
    game.edit((draft) => {
      draft.cards[target]!.damage = 3;
    });
    cast(game, "heal");
    expect(damageOf(game, target)).toBe(0);
  });

  it("recalls a unit at a battlefield to its controller's Base", () => {
    const game = makeGame({ p1: { hand: ["recall"] }, p2: { base: ["four"] } });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "recall");
    expect(baseOf(game, "p2")).toEqual([target]);
    expect(game.state.battlefields[0]!.units).toEqual([]);
  });

  it("gains points through a performed gainPoints", () => {
    const game = makeGame({ p1: { hand: ["point"] } });
    cast(game, "point");
    expect(game.state.players.p1.points).toBe(2);
  });
});
