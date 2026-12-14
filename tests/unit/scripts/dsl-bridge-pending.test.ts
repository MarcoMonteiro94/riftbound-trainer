import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  addEffect,
  expireThisCombatEffects,
  moveCard,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type KeywordInstance,
  type Seat,
} from "@/lib/sim/engine";
import { stepSchema } from "@/lib/sim/scripts";
import { scenario } from "./harness";

/*
 * #209: what the DSL ↔ F2 bridge (#68) left open: temporary control, Bonus
 * Damage raising the targets of a split, the log line of prevented damage,
 * the Attack Trigger of a unit that arrives after the Combat opened and
 * Tank with Backline on one unit.
 */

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
  stealTurn: spell("stealTurn"),
  stealNext: spell("stealNext"),
  stealForever: spell("stealForever"),
  wave: spell("wave"),
  pair: spell("pair"),
  ward: spell("ward"),
  strike: spell("strike"),
};

const choose = (bind: string, filter: object = { type: "unit" }) => ({
  kind: "choose",
  filter,
  count: { exact: 1 },
  bind,
});

const steal = (name: string, duration?: string) => ({
  name,
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      choose("t", { type: "unit", controller: "enemy" }),
      { kind: "gainControl", target: { bound: "t" }, ...(duration ? { duration } : {}) },
    ],
  },
});

const SCRIPTS = [
  // "Gain control of an enemy unit this turn."
  steal("stealTurn", "thisTurn"),
  // "Gain control of an enemy unit until your next turn."
  steal("stealNext", "untilYourNextTurn"),
  // "Gain control of an enemy unit."
  steal("stealForever"),
  // "Deal 2 split among any number of units."
  {
    name: "wave",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        { kind: "split", filter: { type: "unit" }, total: 2, bind: "t" },
        { kind: "deal", split: { bound: "t" } },
      ],
    },
  },
  // "Deal 2 split among up to 2 units."
  {
    name: "pair",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        { kind: "split", filter: { type: "unit" }, total: 2, upTo: 2, bind: "t" },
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
  // "Deal 3 to a unit at a battlefield."
  {
    name: "strike",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        choose("t", { type: "unit", location: "battlefield" }),
        { kind: "deal", target: { bound: "t" }, amount: 3 },
      ],
    },
  },
];

type Game = ReturnType<typeof makeGame>;

const DECK = ["three", "three", "three", "three", "three", "three", "three", "three"];

/** Both decks hold enough cards to play through a few turns. */
function makeGame(setup: Parameters<typeof scenario>[0]) {
  return scenario(
    { ...setup, p1: { mainDeck: DECK, ...setup.p1 }, p2: { mainDeck: DECK, ...setup.p2 } },
    DEFS,
    SCRIPTS,
  );
}

const baseOf = (game: Game, seat: Seat) => game.state.players[seat].base;
const controllerOf = (game: Game, id: CardInstanceId) => game.state.cards[id]?.controller;
const toBattlefield = (game: Game, id: CardInstanceId, index = 0) =>
  game.edit((draft) => {
    moveCard(draft, id, { zone: "battlefield", battlefield: index, slot: "units" });
  });
const damageOf = (game: Game, id: CardInstanceId) => game.state.cards[id]!.damage;

/** Plays `defId`, answers each pending decision in order and lets it resolve; returns the events. */
function cast(game: Game, defId: string, answers: unknown[] = []): GameEvent[] {
  const events: GameEvent[] = [...game.play(defId).events];
  for (const answer of answers) events.push(...game.decide(answer).events);
  if (game.state.chain.items.length > 0) {
    const needsBoth = game.state.chain.passes.length === 0;
    events.push(...game.apply({ type: "passPriority", seat: game.state.chain.priority! }).events);
    if (needsBoth) {
      events.push(...game.apply({ type: "passPriority", seat: game.state.chain.priority! }).events);
    }
  }
  return events;
}

/** Ends the turn of whoever has it; returns the events of the Cleanups that follow. */
function endTurn(game: Game): GameEvent[] {
  return [...game.apply({ type: "endTurn", seat: game.state.turn.turnPlayer }).events];
}

/* ---------------------------------------------------------------- */
/*  1. Temporary control (191)                                      */
/* ---------------------------------------------------------------- */

describe("gainControl with a duration (191)", () => {
  it("'this turn': the unit is yours until the Ending Special Cleanup, then goes back", () => {
    const game = makeGame({ p1: { hand: ["stealTurn"] }, p2: { base: ["three"] } });
    const target = baseOf(game, "p2")[0]!;
    cast(game, "stealTurn");
    expect(controllerOf(game, target)).toBe("p1");
    expect(game.state.effects).toHaveLength(1);
    expect(game.state.effects[0]).toMatchObject({
      op: { kind: "control", seat: "p1", restoreTo: "p2" },
      duration: "thisTurn",
      target,
    });
    const events = endTurn(game);
    expect(controllerOf(game, target)).toBe("p2");
    expect(game.state.effects).toEqual([]);
    expect(events).toContainEqual({
      kind: "controllerChanged",
      card: target,
      from: "p1",
      to: "p2",
    });
  });

  it("without a duration the control is permanent: no effect, nothing comes back", () => {
    const game = makeGame({ p1: { hand: ["stealForever"] }, p2: { base: ["three"] } });
    const target = baseOf(game, "p2")[0]!;
    cast(game, "stealForever");
    expect(game.state.effects).toEqual([]);
    endTurn(game);
    endTurn(game);
    expect(controllerOf(game, target)).toBe("p1");
  });

  it("'until your next turn' lasts through the opponent's turn and ends with yours", () => {
    const game = makeGame({ p1: { hand: ["stealNext"] }, p2: { base: ["three"] } });
    const target = baseOf(game, "p2")[0]!;
    cast(game, "stealNext");
    expect(game.state.effects[0]).toMatchObject({ duration: "untilYourNextTurn" });
    endTurn(game);
    expect(game.state.turn.turnPlayer).toBe("p2");
    expect(controllerOf(game, target)).toBe("p1");
    endTurn(game);
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(controllerOf(game, target)).toBe("p1");
    endTurn(game);
    expect(controllerOf(game, target)).toBe("p2");
    expect(game.state.effects).toEqual([]);
  });

  it("a unit that left the board is not given back, and the effect goes with it", () => {
    const game = makeGame({ p1: { hand: ["stealTurn"] }, p2: { base: ["three"] } });
    const target = baseOf(game, "p2")[0]!;
    cast(game, "stealTurn");
    game.edit((draft) => {
      draft.cards[target]!.damage = 3;
    });
    endTurn(game);
    expect(game.state.cards[target]).toBeUndefined();
    expect(game.state.effects).toEqual([]);
  });

  it("a unit someone else took meanwhile is not given back by this effect", () => {
    const game = makeGame({ p1: { hand: ["stealTurn"] }, p2: { base: ["three"] } });
    const target = baseOf(game, "p2")[0]!;
    cast(game, "stealTurn");
    // p2 took it back some other way: it is p2's already, so there is nothing to give.
    game.edit((draft) => {
      draft.cards[target]!.controller = "p2";
    });
    const events = endTurn(game);
    expect(controllerOf(game, target)).toBe("p2");
    expect(events.some((event) => event.kind === "controllerChanged")).toBe(false);
    expect(game.state.effects).toEqual([]);
  });

  it("two temporary changes on one unit unwind in order: the one that ends first hands its way back to the next", () => {
    const game = makeGame({ p1: { base: ["three"] }, p2: { base: ["three"] } });
    const [source] = baseOf(game, "p1");
    const target = baseOf(game, "p2")[0]!;
    const take = (seat: Seat, duration: "thisTurn" | "untilEndOfNextTurn") =>
      game.edit((draft) => {
        const from = draft.cards[target]!.controller;
        draft.cards[target]!.controller = seat;
        addEffect(
          draft,
          game.defs,
          {
            sourceId: source!,
            target,
            op: { kind: "control", seat, restoreTo: from },
            duration,
            controller: seat,
          },
          DEFAULT_RULES.effectProviders,
        );
      });
    // p1 takes it this turn, then p2 takes it back until the end of next turn.
    take("p1", "thisTurn");
    take("p2", "untilEndOfNextTurn");
    expect(controllerOf(game, target)).toBe("p2");
    endTurn(game);
    // p1's change ended under p2's: p2 keeps it, and the original controller is p2.
    expect(controllerOf(game, target)).toBe("p2");
    expect(game.state.effects).toHaveLength(1);
    endTurn(game);
    expect(game.state.effects).toEqual([]);
    expect(controllerOf(game, target)).toBe("p2");
  });

  it("two temporary changes that end together give the unit back to who had it first", () => {
    const game = makeGame({ p1: { base: ["three"] }, p2: { base: ["three"] } });
    const [source] = baseOf(game, "p1");
    const target = baseOf(game, "p2")[0]!;
    for (const seat of ["p1", "p2"] as const) {
      game.edit((draft) => {
        const from = draft.cards[target]!.controller;
        draft.cards[target]!.controller = seat;
        addEffect(
          draft,
          game.defs,
          {
            sourceId: source!,
            target,
            op: { kind: "control", seat, restoreTo: from },
            duration: "thisTurn",
            controller: seat,
          },
          DEFAULT_RULES.effectProviders,
        );
      });
    }
    endTurn(game);
    expect(controllerOf(game, target)).toBe("p2");
    expect(game.state.effects).toEqual([]);
  });

  it("'this combat' ends with the Combat and gives the unit back", () => {
    const game = makeGame({ p1: { base: ["three"] }, p2: { base: ["four"] } });
    const mine = baseOf(game, "p1")[0]!;
    const theirs = baseOf(game, "p2")[0]!;
    toBattlefield(game, theirs);
    const events: GameEvent[] = [];
    game.edit((draft) => {
      draft.cards[theirs]!.controller = "p1";
      addEffect(
        draft,
        game.defs,
        {
          sourceId: mine,
          target: theirs,
          op: { kind: "control", seat: "p1", restoreTo: "p2" },
          duration: "thisCombat",
          controller: "p1",
        },
        DEFAULT_RULES.effectProviders,
      );
    });
    const after = produce(game.state, (draft) => {
      expireThisCombatEffects(draft, events);
    });
    expect(after.cards[theirs]!.controller).toBe("p2");
    expect(after.effects).toEqual([]);
    expect(events).toEqual([{ kind: "controllerChanged", card: theirs, from: "p1", to: "p2" }]);
  });

  it("the replay is the same: temporary control reads no clock", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: ["stealTurn"] }, p2: { base: ["three"] } });
      cast(game, "stealTurn");
      endTurn(game);
      return JSON.stringify(game.state);
    };
    expect(run()).toBe(run());
  });

  it("the schema takes a duration of the ones that end by themselves, not 'whileSourceOnBoard'", () => {
    const step = { kind: "gainControl", target: "self" };
    for (const duration of [
      "thisTurn",
      "thisCombat",
      "untilEndOfNextTurn",
      "untilYourNextTurn",
      "permanent",
    ]) {
      expect(stepSchema.safeParse({ ...step, duration }).success).toBe(true);
    }
    expect(stepSchema.safeParse({ ...step, duration: "whileSourceOnBoard" }).success).toBe(false);
    expect(stepSchema.safeParse({ ...step, duration: "forever" }).success).toBe(false);
  });
});

/* ---------------------------------------------------------------- */
/*  2. Bonus Damage and the targets of a split (715.3)              */
/* ---------------------------------------------------------------- */

describe("Bonus Damage raises the cap of targets of a split (715.3, 355.14.c)", () => {
  it("'among any number of units' for 2: 3 targets with 1 Bonus Damage, 1 each", () => {
    const game = makeGame({
      p1: { hand: ["wave"], base: ["annie"] },
      p2: { base: ["five", "five", "five"] },
    });
    const targets = baseOf(game, "p2");
    game.play("wave");
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseObjects",
      params: { min: 1, max: 3 },
    });
    game.decide(targets);
    game.passBoth();
    // 2 + 1 Bonus Damage among 3 units: one legal division, taken for the player.
    expect(game.state.pendingDecision).toBeNull();
    expect(targets.map((id) => damageOf(game, id))).toEqual([1, 1, 1]);
  });

  it("without Bonus Damage the cap stays at the amount", () => {
    const game = makeGame({
      p1: { hand: ["wave"] },
      p2: { base: ["five", "five", "five"] },
    });
    const targets = baseOf(game, "p2");
    game.play("wave");
    expect(game.state.pendingDecision).toMatchObject({ params: { min: 1, max: 2 } });
    expect(() => game.decide(targets)).toThrow();
    game.decide(targets.slice(0, 2));
    game.passBoth();
    expect(targets.map((id) => damageOf(game, id))).toEqual([1, 1, 0]);
  });

  it("an explicit 'up to 2' stays 2 even with Bonus Damage", () => {
    const game = makeGame({
      p1: { hand: ["pair"], base: ["annie"] },
      p2: { base: ["five", "five", "five"] },
    });
    const targets = baseOf(game, "p2");
    game.play("pair");
    expect(game.state.pendingDecision).toMatchObject({ params: { min: 0, max: 2 } });
    expect(() => game.decide(targets)).toThrow();
  });

  it("the opponent's Bonus Damage does not raise your cap", () => {
    const game = makeGame({
      p1: { hand: ["wave"] },
      p2: { base: ["five", "five", "annie"] },
    });
    game.play("wave");
    expect(game.state.pendingDecision).toMatchObject({ params: { max: 2 } });
  });

  it("the Bonus Damage is gone at resolution: the last targets chosen get nothing", () => {
    const game = makeGame({
      p1: { hand: ["wave"], base: ["annie"] },
      p2: { base: ["five", "five", "five"] },
    });
    const targets = baseOf(game, "p2");
    const annie = baseOf(game, "p1")[0]!;
    game.play("wave");
    game.decide(targets);
    // Annie leaves with the spell on the chain: 2 damage for 3 targets.
    game.edit((draft) => {
      moveCard(draft, annie, { zone: "trash", seat: "p1" });
    });
    game.passBoth();
    expect(game.state.pendingDecision).toBeNull();
    expect(targets.map((id) => damageOf(game, id))).toEqual([1, 1, 0]);
  });
});

/* ---------------------------------------------------------------- */
/*  3. Log line for prevented damage (438)                          */
/* ---------------------------------------------------------------- */

describe("damagePrevented (438.3)", () => {
  it("a Prevent that absorbs part of a Deal reports how much", () => {
    const game = makeGame({ p1: { hand: ["ward", "strike"] }, p2: { base: ["five"] } });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "ward");
    const events = cast(game, "strike");
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "damagePrevented", target, amount: 2, combat: false }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({ kind: "damageDealt", target, amount: 1 }),
    );
  });

  it("a Prevent bigger than the Deal reports the damage it took, not its value", () => {
    const game = makeGame({ p1: { hand: ["ward", "strike"] }, p2: { base: ["five"] } });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    cast(game, "ward");
    game.edit((draft) => {
      draft.replacements[0]!.prevent!.remaining = 7;
    });
    const events = cast(game, "strike");
    expect(events.filter((event) => event.kind === "damagePrevented")).toEqual([
      expect.objectContaining({ amount: 3 }),
    ]);
    expect(events.some((event) => event.kind === "damageDealt")).toBe(false);
  });

  it("a Deal nothing prevents has no line", () => {
    const game = makeGame({ p1: { hand: ["strike"] }, p2: { base: ["five"] } });
    const target = baseOf(game, "p2")[0]!;
    toBattlefield(game, target);
    const events = cast(game, "strike");
    expect(events.some((event) => event.kind === "damagePrevented")).toBe(false);
  });
});

// The Attack Trigger (4) and Tank with Backline (5) are in tests/unit/engine/f2-late-attack.test.ts.
