import { describe, expect, it } from "vitest";
import {
  hashState,
  moveCard,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type Seat,
} from "@/lib/sim/engine";
import { scenario } from "./harness";

/**
 * #148: o resultado do `deal` ("if this kills it"). O dano letal só mata no
 * Cleanup (323.4, 142.4.b), depois do feitiço; o `deal` grava em `bindLethal` as
 * unidades que recebem dano letal DESTE Deal, e a condição `dealtLethal` lê isso.
 */

const unit = (id: string, might: number): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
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

const DEFS: CardDefinitionMap = {
  three: unit("three", 3),
  four: unit("four", 4),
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
  disintegrate: spell("disintegrate"),
  twice: spell("twice"),
  overkill: spell("overkill"),
  volley: spell("volley"),
  nothing: spell("nothing"),
  ward: spell("ward"),
  filler: unit("filler", 1),
};

const choose = (bind: string, filter: object = { type: "unit" }) => ({
  kind: "choose",
  filter,
  count: { exact: 1 },
  bind,
});
const drawIfLethal = {
  kind: "if",
  condition: { kind: "dealtLethal", bound: "killed" },
  then: { kind: "draw", amount: 1 },
};

const SCRIPTS = [
  // Disintegrate: "Deal 3 to a unit at a battlefield. If this kills it, draw 1."
  {
    name: "disintegrate",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        choose("t", { type: "unit", location: "battlefield" }),
        { kind: "deal", target: { bound: "t" }, amount: 3, bind: "hit", bindLethal: "killed" },
        drawIfLethal,
      ],
    },
  },
  // "Deal 3 split among up to 2 units. If this kills a unit, draw 1."
  {
    name: "volley",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        { kind: "split", filter: { type: "unit" }, total: 3, upTo: 2, bind: "t" },
        { kind: "deal", split: { bound: "t" }, bindLethal: "killed" },
        drawIfLethal,
      ],
    },
  },
  // Two Deals of 2 to the same unit: the second one kills it.
  {
    name: "twice",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        choose("t"),
        { kind: "deal", target: { bound: "t" }, amount: 2, bindLethal: "first" },
        { kind: "deal", target: { bound: "t" }, amount: 2, bindLethal: "killed" },
        {
          kind: "if",
          condition: { kind: "dealtLethal", bound: "first" },
          then: { kind: "draw", amount: 2 },
          else: drawIfLethal,
        },
      ],
    },
  },
  // Deal 3, then 1 more: the second Deal finds the unit already holding lethal damage.
  {
    name: "overkill",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        choose("t"),
        { kind: "deal", target: { bound: "t" }, amount: 3, bindLethal: "first" },
        { kind: "deal", target: { bound: "t" }, amount: 1, bindLethal: "second" },
        {
          kind: "if",
          condition: { kind: "dealtLethal", bound: "second" },
          then: { kind: "draw", amount: 2 },
          else: {
            kind: "if",
            condition: { kind: "dealtLethal", bound: "first" },
            then: { kind: "draw", amount: 1 },
          },
        },
      ],
    },
  },
  // A Deal that deals nothing (0): the binding exists and is empty.
  {
    name: "nothing",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        choose("t"),
        { kind: "deal", target: { bound: "t" }, amount: 0, bindLethal: "killed" },
        drawIfLethal,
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
];

type Game = ReturnType<typeof makeGame>;

function makeGame(setup: Parameters<typeof scenario>[0]) {
  return scenario(setup, DEFS, SCRIPTS);
}

const baseOf = (game: Game, seat: Seat) => game.state.players[seat].base;
const toBattlefield = (game: Game, id: CardInstanceId) =>
  game.edit((draft) => {
    moveCard(draft, id, { zone: "battlefield", battlefield: 0, slot: "units" });
  });
const handOf = (game: Game, seat: Seat) =>
  game.state.players[seat].hand.map((id) => game.state.cards[id]!.defId);

/** Plays `defId`, answers each pending decision in order and lets it resolve. */
function cast(game: Game, defId: string, answers: unknown[] = []) {
  game.play(defId);
  for (const answer of answers) if (game.state.pendingDecision) game.decide(answer);
  for (let guard = 0; guard < 20 && game.state.chain.items.length > 0; guard++) game.passBoth();
}

/** p1 plays Disintegrate on a unit of `might` at a battlefield; returns the game and the unit. */
function disintegrate(might: "three" | "four" | "five", before?: (game: Game, id: string) => void) {
  const game = makeGame({
    p1: { hand: ["disintegrate"], mainDeck: ["filler"] },
    p2: { base: [might] },
  });
  const target = baseOf(game, "p2")[0]!;
  toBattlefield(game, target);
  before?.(game, target);
  cast(game, "disintegrate");
  return { game, target };
}

describe("Disintegrate: Deal 3 to a unit at a battlefield. If this kills it, draw 1.", () => {
  it("a unit with 3 Might takes lethal damage: you draw 1, and it dies in the Cleanup", () => {
    const { game, target } = disintegrate("three");
    expect(handOf(game, "p1")).toEqual(["filler"]);
    expect(game.state.cards[target]).toBeUndefined();
    expect(game.state.players.p2.trash.map((id) => game.state.cards[id]!.defId)).toEqual(["three"]);
  });

  it("a unit with 4 Might survives: no draw", () => {
    const { game, target } = disintegrate("four");
    expect(handOf(game, "p1")).toEqual([]);
    expect(game.state.cards[target]!.damage).toBe(3);
  });

  it("damage reduced below lethal by a Prevent: no draw", () => {
    const game = makeGame({
      p1: { hand: ["ward", "disintegrate"], mainDeck: ["filler"] },
      p2: { base: ["three"] },
    });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "ward");
    cast(game, "disintegrate");
    // 3 - 2 prevented = 1 damage, short of the 3 Might.
    expect(game.state.cards[target]!.damage).toBe(1);
    expect(handOf(game, "p1")).toEqual([]);
  });

  it("damage prevented entirely: no draw", () => {
    const game = makeGame({
      p1: { hand: ["ward", "disintegrate"], mainDeck: ["filler"] },
      p2: { base: ["three"] },
    });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "ward");
    game.edit((draft) => {
      draft.replacements[0]!.prevent!.remaining = "all";
    });
    cast(game, "disintegrate");
    expect(game.state.cards[target]!.damage).toBe(0);
    expect(game.state.cards[target]).toBeDefined();
    expect(handOf(game, "p1")).toEqual([]);
  });

  it("Bonus Damage that makes the hit lethal counts (715.4): 3 + 1 kills a 4 Might unit", () => {
    const game = makeGame({
      p1: { hand: ["disintegrate"], base: ["annie"], mainDeck: ["filler"] },
      p2: { base: ["four"] },
    });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "disintegrate");
    expect(game.state.cards[target]).toBeUndefined();
    expect(handOf(game, "p1")).toEqual(["filler"]);
  });

  it("damage already marked adds up: this hit is what makes it lethal", () => {
    const { game, target } = disintegrate("five", (g, id) =>
      g.edit((draft) => {
        draft.cards[id as CardInstanceId]!.damage = 2;
      }),
    );
    expect(game.state.cards[target]).toBeUndefined();
    expect(handOf(game, "p1")).toEqual(["filler"]);
  });
});

describe("the result of a deal that did less (359.3.e.6)", () => {
  it("a Deal of 0 deals nothing, binds an empty result and the condition is false", () => {
    const game = makeGame({
      p1: { hand: ["nothing"], mainDeck: ["filler"] },
      p2: { base: ["three"] },
    });
    cast(game, "nothing");
    expect(handOf(game, "p1")).toEqual([]);
  });

  it("a target that became invalid before resolution: the Deal is skipped and the result is empty", () => {
    const game = makeGame({
      p1: { hand: ["disintegrate"], mainDeck: ["filler"] },
      p2: { base: ["three"] },
    });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    game.play("disintegrate");
    // The unit leaves the board while the spell waits on the chain.
    game.edit((draft) => {
      moveCard(draft, target, { zone: "trash", seat: "p2" });
    });
    game.passBoth();
    expect(handOf(game, "p1")).toEqual([]);
  });
});

describe("the result is per Deal and per unit", () => {
  it("a split Deal: lethal to one of two units is enough for the condition", () => {
    const game = makeGame({
      p1: { hand: ["volley"], mainDeck: ["filler"] },
      p2: { base: ["three", "four"] },
    });
    const [a, b] = baseOf(game, "p2");
    game.play("volley");
    game.decide([a, b]);
    game.passBoth();
    // 2 to `three` and 1 to `four`: nothing lethal.
    game.decide({ [a!]: 2, [b!]: 1 });
    expect(handOf(game, "p1")).toEqual([]);
  });

  it("a split with nothing to divide deals nothing: the result is empty, not unbound", () => {
    const game = makeGame({ p1: { hand: ["volley"], mainDeck: ["filler"] } });
    game.play("volley");
    game.passBoth();
    expect(game.state.pendingDecision).toBeNull();
    expect(handOf(game, "p1")).toEqual([]);
  });

  it("a split Deal that gives one unit its lethal damage: draw", () => {
    const game = makeGame({
      p1: { hand: ["volley"], mainDeck: ["filler"] },
      p2: { base: ["three", "four"] },
    });
    const [a, b] = baseOf(game, "p2");
    game.play("volley");
    // Up to 2 units chosen, but one: the whole 3 goes to it, no division to ask.
    game.decide([a]);
    game.passBoth();
    game.passBoth();
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.cards[b!]!.damage).toBe(0);
    expect(handOf(game, "p1")).toEqual(["filler"]);
  });

  it("a Deal on a unit that already holds lethal damage did not kill it: only the first Deal gets the draw", () => {
    const game = makeGame({
      p1: { hand: ["overkill"], mainDeck: ["filler", "filler"] },
      p2: { base: ["three"] },
    });
    toBattlefield(game, baseOf(game, "p2")[0]!);
    cast(game, "overkill");
    expect(handOf(game, "p1")).toEqual(["filler"]);
  });

  it("each Deal has its own result: the first Deal's damage is not lethal, the second one's is", () => {
    const game = makeGame({
      p1: { hand: ["twice"], mainDeck: ["filler", "filler"] },
      p2: { base: ["three"] },
    });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "twice");
    // 2 first (not lethal for 3 Might), then 2 more (4 ≥ 3): only the second killed it.
    expect(handOf(game, "p1")).toEqual(["filler"]);
  });
});

describe("determinism", () => {
  it("the same game twice gives the same state", () => {
    const run = () => disintegrate("three").game.state;
    expect(hashState(run())).toBe(hashState(run()));
  });
});
