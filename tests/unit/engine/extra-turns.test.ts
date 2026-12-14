import { describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  hashState,
  moveCard,
  queueExtraTurn,
  turnWindowEnd,
  upcomingTurnOwners,
  type CardDefinition,
  type CardDefinitionMap,
  type GameEvent,
  type GamePhase,
  type GameState,
  type Seat,
} from "@/lib/sim/engine";
import { cardScriptSchema } from "@/lib/sim/scripts";
import { scenario } from "../scripts/harness";

/* ---------------------------------------------------------------- */
/*  Cards                                                           */
/* ---------------------------------------------------------------- */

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
  // "Take a turn after this."
  warp: spell("warp"),
  warp2: spell("warp2"),
  // "Your opponent takes a turn after this."
  gift: spell("gift"),
  // "Gain control of an enemy unit until your next turn."
  stealNext: spell("stealNext"),
  // "Prevent the next 2 damage to a friendly unit until your next turn."
  wardNext: spell("wardNext"),
  // "At the start of your next turn, draw 1."
  nextTurnDraw: spell("nextTurnDraw"),
  // "Until your next turn, the next damage dealt to a unit is skipped."
  skipNext: spell("skipNext"),
  victim: {
    id: "victim",
    name: "victim",
    type: "unit",
    domains: [],
    energyCost: 0,
    powerCost: [],
    might: 2,
    tags: [],
  },
  unit: {
    id: "unit",
    name: "unit",
    type: "unit",
    domains: [],
    energyCost: 0,
    powerCost: [],
    might: 2,
    tags: [],
  },
  looper: { ...spell("looper"), type: "unit", might: 1 },
  rune: {
    id: "rune",
    name: "rune",
    type: "rune",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
  },
};

const SCRIPTS = [
  { name: "warp", abilities: [], effect: { kind: "takeExtraTurn" } },
  { name: "warp2", abilities: [], effect: { kind: "takeExtraTurn" } },
  { name: "gift", abilities: [], effect: { kind: "takeExtraTurn", who: "opponent" } },
  {
    name: "stealNext",
    abilities: [],
    effect: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "enemy" },
          count: { exact: 1 },
          bind: "t",
        },
        { kind: "gainControl", target: { bound: "t" }, duration: "untilYourNextTurn" },
      ],
    },
  },
  {
    name: "wardNext",
    abilities: [],
    effect: {
      kind: "prevent",
      target: { type: "unit", controller: "friendly" },
      amount: 2,
      duration: "untilYourNextTurn",
    },
  },
  {
    name: "nextTurnDraw",
    abilities: [],
    effect: {
      kind: "createDelayed",
      delayed: {
        window: { duration: "untilYourNextTurn" },
        ability: {
          id: "nextTurn",
          kind: "triggered",
          trigger: { event: "phaseStarted", phase: "beginning", player: "you" },
          effect: { kind: "draw", amount: 1 },
        },
      },
    },
  },
  {
    name: "skipNext",
    abilities: [],
    effect: {
      kind: "skip",
      event: "dealDamage",
      filter: { type: "unit" },
      window: { duration: "untilYourNextTurn", once: true },
    },
  },
  // "At the end of your turn, take a turn after this."
  {
    name: "looper",
    abilities: [
      {
        id: "again",
        kind: "triggered",
        trigger: { event: "stepStarted", step: "ending", player: "you" },
        effect: { kind: "takeExtraTurn" },
      },
    ],
  },
  {
    name: "unit",
    abilities: [
      {
        id: "atEnd",
        kind: "triggered",
        trigger: { event: "stepStarted", step: "ending", player: "you" },
        effect: { kind: "gainPoint" },
      },
    ],
  },
];

/** Enough cards to draw and runes to channel through six turns. */
const DECK = Array.from({ length: 12 }, () => "unit");
const RUNES = Array.from({ length: 12 }, () => "rune");

function makeGame(setup: Parameters<typeof scenario>[0] = {}, turn = 3) {
  const game = scenario(
    {
      turn,
      p1: { mainDeck: DECK, runeDeck: RUNES, ...setup.p1 },
      p2: { mainDeck: DECK, runeDeck: RUNES, ...setup.p2 },
    },
    DEFS,
    SCRIPTS,
  );
  const owners: Seat[] = [];
  const events: GameEvent[] = [];
  return {
    game,
    owners,
    events,
    /**
     * The turn player ends their turn and both pass on what the Ending Phase
     * put on the chain; records the owner of the turn that starts.
     */
    endTurn() {
      const produced = game.apply({ type: "endTurn", seat: game.state.turn.turnPlayer }).events;
      let guard = 0;
      while (game.state.chain.items.length > 0 && guard++ < 20) {
        const seat = game.state.chain.priority!;
        produced.push(...game.apply({ type: "passPriority", seat }).events);
      }
      events.push(...produced);
      owners.push(game.state.turn.turnPlayer);
      return produced;
    },
  };
}

const cast = (game: ReturnType<typeof makeGame>["game"], defId: string) => {
  game.play(defId);
  game.passBoth();
};

/* ---------------------------------------------------------------- */

describe("takeExtraTurn (735–737)", () => {
  it("p1 takes a turn after turn 3: turn 4 is p1's and turn 5 is p2's", () => {
    const { game, endTurn } = makeGame({ p1: { hand: ["warp"] } });
    expect(game.state.turn.number).toBe(3);
    expect(game.state.turn.turnPlayer).toBe("p1");

    cast(game, "warp");
    expect(game.state.turn.extraTurns).toEqual(["p1"]);
    // The Additional Turn is queued, not played: the current turn goes on.
    expect(game.state.turn.number).toBe(3);

    endTurn();
    expect(game.state.turn.number).toBe(4);
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(game.state.turn.extraTurns).toBeUndefined();

    endTurn();
    expect(game.state.turn.number).toBe(5);
    expect(game.state.turn.turnPlayer).toBe("p2");
    // Back to the regular order (737): nothing is left of the extra turn.
    expect(game.state.turn.extraTurn).toBeUndefined();

    endTurn();
    expect(game.state.turn.turnPlayer).toBe("p1");
    assertConservation(game.state);
  });

  it("a turn without effects alternates as before", () => {
    const { game, owners, endTurn } = makeGame();
    endTurn();
    endTurn();
    endTurn();
    expect(owners).toEqual(["p2", "p1", "p2"]);
    expect(game.state.turn.extraTurns).toBeUndefined();
    expect(game.state.turn.extraTurn).toBeUndefined();
  });

  it("the opponent's extra turn does not change the order: they play twice in a row (737)", () => {
    const { game, owners, endTurn } = makeGame({ p1: { hand: ["gift"] } });
    cast(game, "gift");
    expect(game.state.turn.extraTurns).toEqual(["p2"]);
    endTurn();
    endTurn();
    endTurn();
    // Turn 3 p1 → 4 p2 (Additional) → 5 p2 (the regular one) → 6 p1.
    expect(owners).toEqual(["p2", "p2", "p1"]);
  });

  it("an Additional Turn is a turn started: the event says so and the counter counts it", () => {
    const { game, events, endTurn } = makeGame({ p1: { hand: ["warp"] } });
    const before = game.state.turn.turnsStarted.p1;
    cast(game, "warp");
    endTurn();
    endTurn();
    const started = events.filter((e) => e.kind === "turnStarted");
    expect(started).toEqual([
      { kind: "turnStarted", number: 4, turnPlayer: "p1", extra: true },
      { kind: "turnStarted", number: 5, turnPlayer: "p2" },
    ]);
    expect(game.state.turn.turnsStarted.p1).toBe(before + 1);
  });

  it("an effect that resolves during the Additional Turn queues another after it", () => {
    const { game, owners, endTurn } = makeGame({ p1: { hand: ["warp"] } });
    cast(game, "warp");
    endTurn();
    expect(game.state.turn.number).toBe(4);
    game.edit((draft) => {
      queueExtraTurn(draft, "p2");
    });
    endTurn();
    endTurn();
    // 4 p1* → 5 p2* (queued during turn 4) → 6 p2, the regular turn after p1's turn 3 → 7 p1.
    expect(owners).toEqual(["p1", "p2", "p2"]);
    expect(game.state.turn.number).toBe(6);
    expect(game.state.turn.turnPlayer).toBe("p2");
    expect(game.state.turn.extraTurn).toBeUndefined();
    endTurn();
    expect(game.state.turn.turnPlayer).toBe("p1");
  });
});

describe("an effect that resolves in the Ending Phase", () => {
  it("still inserts the turn right after the current one", () => {
    const { game, owners, events, endTurn } = makeGame({ p1: { base: ["looper"] } });
    expect(game.state.turn.extraTurns).toBeUndefined();
    endTurn();
    // The trigger resolved in turn 3's Ending Step: turn 4 is p1's Additional Turn,
    // whose own Ending Step queues one more (the unit is still there).
    expect(owners).toEqual(["p1"]);
    expect(events.find((e) => e.kind === "turnStarted")).toEqual({
      kind: "turnStarted",
      number: 4,
      turnPlayer: "p1",
      extra: true,
    });
    expect(game.state.turn.extraTurn).toEqual({ after: "p1" });
    game.edit((draft) => {
      for (const id of [...draft.players.p1.base])
        moveCard(draft, id, { zone: "trash", seat: "p1" });
    });
    endTurn();
    expect(owners).toEqual(["p1", "p2"]);
  });
});

describe("several Additional Turns (738)", () => {
  it("the most recently queued turn is played first (738 example, LIFO): warp then gift plays p2 then p1", () => {
    const { game, owners, endTurn } = makeGame({ p1: { hand: ["warp", "gift"] } });
    cast(game, "warp");
    cast(game, "gift");
    expect(game.state.turn.extraTurns).toEqual(["p2", "p1"]);
    endTurn();
    endTurn();
    endTurn();
    endTurn();
    // 3 p1 → 4 p2* → 5 p1* → 6 p2 (regular) → 7 p1.
    expect(owners).toEqual(["p2", "p1", "p2", "p1"]);
    expect(game.state.turn.number).toBe(7);
  });

  it("the most recently queued turn is played first (738 example, LIFO): gift then warp plays p1 then p2", () => {
    const { game, owners, endTurn } = makeGame({ p1: { hand: ["gift", "warp"] } });
    cast(game, "gift");
    cast(game, "warp");
    expect(game.state.turn.extraTurns).toEqual(["p1", "p2"]);
    endTurn();
    endTurn();
    endTurn();
    endTurn();
    // 3 p1 → 4 p1* → 5 p2* → 6 p2 (regular) → 7 p1.
    expect(owners).toEqual(["p1", "p2", "p2", "p1"]);
  });

  it("two for the same player are played one after the other", () => {
    const { game, owners, endTurn } = makeGame({ p1: { hand: ["warp", "warp2"] } });
    cast(game, "warp");
    cast(game, "warp2");
    endTurn();
    endTurn();
    endTurn();
    expect(owners).toEqual(["p1", "p1", "p2"]);
    expect(game.state.turn.number).toBe(6);
  });

  it("the effect of the other player counts in the order too: it resolves between the two", () => {
    // p2's effect resolves in p2's own turn 4 (p2 is the controller there).
    const { game, owners, endTurn } = makeGame({ p2: { hand: ["warp"] } }, 4);
    game.edit((draft) => {
      // The state starts in p1's Main: hand the turn to p2 as turn 4.
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    cast(game, "warp");
    endTurn();
    endTurn();
    expect(owners).toEqual(["p2", "p1"]);
    expect(game.state.turn.number).toBe(6);
  });
});

describe("the Additional Turn is a whole turn (315–317)", () => {
  it("walks Awaken, Beginning, Channel, Draw, Main and Ending", () => {
    const { game, events, endTurn } = makeGame({ p1: { hand: ["warp"] } });
    cast(game, "warp");
    endTurn();
    expect(game.state.turn.number).toBe(4);
    endTurn();
    const phases = events.flatMap((e) =>
      e.kind === "phaseStarted" && e.turn === 4 ? [e.phase as GamePhase] : [],
    );
    expect(phases).toEqual(["awaken", "beginning", "channel", "draw", "main", "ending"]);
  });

  it("readies, channels 2 runes, draws a card and empties the Rune Pool, like any turn", () => {
    const { game, endTurn } = makeGame({ p1: { hand: ["warp"], exhaustedRunes: ["rune"] } });
    cast(game, "warp");
    const hand = game.state.players.p1.hand.length;
    const runes = (seat: Seat) =>
      game.state.players[seat].base.filter((id) => game.state.cards[id]!.defId === "rune").length;
    const before = runes("p1");
    endTurn();
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(game.state.turn.phase).toBe("main");
    expect(game.state.players.p1.hand).toHaveLength(hand + 1);
    expect(runes("p1")).toBe(before + 2);
    const exhausted = game.state.players.p1.base.filter((id) => game.state.cards[id]!.exhausted);
    expect(exhausted).toEqual([]);
  });

  it("resets the per-turn records and fires 'at the end of your turn' once per turn of its owner", () => {
    const { game, endTurn } = makeGame({
      p1: { hand: ["warp"], base: ["unit"] },
      p2: { base: ["unit"] },
    });
    const points = () => [game.state.players.p1.points, game.state.players.p2.points];
    cast(game, "warp");
    endTurn(); // Ends turn 3 (p1): p1's trigger.
    expect(points()).toEqual([1, 0]);
    endTurn(); // Ends turn 4, the Additional Turn (p1): p1's trigger again.
    expect(points()).toEqual([2, 0]);
    endTurn(); // Ends turn 5 (p2): p2's trigger.
    expect(points()).toEqual([2, 1]);
  });
});

describe("the first Channel of the second player (487.7)", () => {
  const runesOf = (state: GameState, seat: Seat) =>
    state.players[seat].base.filter((id) => state.cards[id]!.defId === "rune").length;

  it("an Additional Turn of the First Player does not repeat or move the bonus", () => {
    const { game, endTurn } = makeGame({ p1: { hand: ["warp"] } }, 1);
    expect(game.state.turn.firstPlayer).toBe("p1");
    cast(game, "warp");
    endTurn(); // Turn 2: p1's Additional Turn, p1's second turn started.
    expect(game.state.turn.turnsStarted).toEqual({ p1: 2, p2: 0 });
    expect(runesOf(game.state, "p2")).toBe(0);
    endTurn(); // Turn 3: p2's first turn: 2 runes + the 487.7 bonus.
    expect(game.state.turn.turnPlayer).toBe("p2");
    expect(runesOf(game.state, "p2")).toBe(3);
    endTurn();
    endTurn(); // p2's second turn: 2 runes, no bonus.
    expect(game.state.turn.turnPlayer).toBe("p2");
    expect(runesOf(game.state, "p2")).toBe(5);
  });

  it("an Additional Turn that is the second player's first turn has the bonus once", () => {
    const { game, endTurn } = makeGame({ p1: { hand: ["gift"] } }, 1);
    cast(game, "gift");
    endTurn(); // Turn 2: p2*, their first turn.
    expect(game.state.turn.turnsStarted).toEqual({ p1: 1, p2: 1 });
    expect(runesOf(game.state, "p2")).toBe(3);
    endTurn(); // Turn 3: p2 again (regular).
    expect(game.state.turn.turnPlayer).toBe("p2");
    expect(runesOf(game.state, "p2")).toBe(5);
  });
});

describe("turn durations with Additional Turns", () => {
  it("'until your next turn' lasts to the controller's next turn in the queue (738)", () => {
    const { game } = makeGame({ p1: { hand: ["warp"] } });
    expect(turnWindowEnd(game.state, "untilYourNextTurn", "p1")).toBe(5);
    expect(turnWindowEnd(game.state, "untilYourNextTurn", "p2")).toBe(4);
    cast(game, "warp");
    expect(turnWindowEnd(game.state, "untilYourNextTurn", "p1")).toBe(4);
    expect(turnWindowEnd(game.state, "untilYourNextTurn", "p2")).toBe(5);
    expect(turnWindowEnd(game.state, "untilEndOfNextTurn", "p1")).toBe(4);
  });

  it("lists the upcoming turn owners in play order (738 example, LIFO)", () => {
    const { game } = makeGame({ p1: { hand: ["gift", "warp"] } });
    expect(upcomingTurnOwners(game.state.turn, 3)).toEqual(["p2", "p1", "p2"]);
    cast(game, "gift");
    cast(game, "warp");
    expect(upcomingTurnOwners(game.state.turn, 4)).toEqual(["p1", "p2", "p2", "p1"]);
  });
});

describe("until your next turn recalculates when an Additional Turn is queued", () => {
  it("a continuous effect created before the extra turn expires at the end of that extra turn", () => {
    const { game, endTurn } = makeGame({
      p1: { hand: ["stealNext", "warp"] },
      p2: { base: ["victim"] },
    });
    const target = game.state.players.p2.base[0]!;
    cast(game, "stealNext");
    expect(game.state.cards[target]!.controller).toBe("p1");
    expect(game.state.effects[0]).toMatchObject({
      duration: "untilYourNextTurn",
      controller: "p1",
      endsAfterTurn: 5,
    });
    cast(game, "warp");
    expect(game.state.effects[0]!.endsAfterTurn).toBe(4);
    endTurn(); // Turn 4: p1's Additional Turn, their next turn.
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(game.state.cards[target]!.controller).toBe("p1");
    endTurn(); // Ends turn 4: the window expires there.
    expect(game.state.effects).toEqual([]);
    expect(game.state.cards[target]!.controller).toBe("p2");
  });

  it("an opponent's Additional Turn queued before yours extends your next turn", () => {
    const { game, endTurn } = makeGame({
      p1: { hand: ["stealNext", "warp"] },
      p2: { base: ["victim"] },
    });
    const target = game.state.players.p2.base[0]!;
    cast(game, "stealNext");
    expect(game.state.effects[0]!.endsAfterTurn).toBe(5);
    cast(game, "warp");
    expect(game.state.effects[0]!.endsAfterTurn).toBe(4);
    // An opponent's extra turn enters ahead of p1's (LIFO): p1's next turn moves to 5.
    game.edit((draft) => queueExtraTurn(draft, "p2"));
    expect(game.state.turn.extraTurns).toEqual(["p2", "p1"]);
    expect(game.state.effects[0]!.endsAfterTurn).toBe(5);
    endTurn(); // Turn 4: p2's Additional Turn.
    expect(game.state.turn.turnPlayer).toBe("p2");
    expect(game.state.cards[target]!.controller).toBe("p1");
    endTurn(); // Turn 5: p1's Additional Turn (p1's next turn).
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(game.state.effects[0]!.endsAfterTurn).toBe(5);
    endTurn(); // Ends turn 5: the window expires.
    expect(game.state.effects).toEqual([]);
    expect(game.state.cards[target]!.controller).toBe("p2");
  });

  it("a Prevent replacement created before the extra turn expires with the extra turn", () => {
    const { game, endTurn } = makeGame({
      p1: { hand: ["wardNext", "warp"], base: ["victim"] },
    });
    cast(game, "wardNext");
    expect(game.state.replacements[0]).toMatchObject({
      controller: "p1",
      prevent: { duration: "untilYourNextTurn", endsAfterTurn: 5 },
    });
    cast(game, "warp");
    expect(game.state.replacements[0]!.prevent!.endsAfterTurn).toBe(4);
    endTurn(); // Turn 4: p1's Additional Turn.
    expect(game.state.replacements).toHaveLength(1);
    endTurn(); // Ends turn 4: the window expires.
    expect(game.state.replacements).toEqual([]);
  });

  it("a Delayed Trigger created before the extra turn fires in that extra turn and then ends", () => {
    const { game, endTurn } = makeGame({ p1: { hand: ["nextTurnDraw", "warp"] } });
    cast(game, "nextTurnDraw");
    expect(game.state.delayed[0]).toMatchObject({
      controller: "p1",
      duration: "untilYourNextTurn",
      endsAfterTurn: 5,
    });
    cast(game, "warp");
    expect(game.state.delayed[0]!.endsAfterTurn).toBe(4);
    const hand = game.state.players.p1.hand.length;
    endTurn(); // Turn 4: p1's Additional Turn: Draw Phase + the delayed trigger.
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(game.state.players.p1.hand).toHaveLength(hand + 2);
    expect(game.state.delayed).toHaveLength(1);
    endTurn(); // Ends turn 4: the window expires there (recalculated from 5 to 4).
    expect(game.state.delayed).toEqual([]);
  });

  it("a Delayed Replacement created before the extra turn expires with the extra turn", () => {
    const { game, endTurn } = makeGame({ p1: { hand: ["skipNext", "warp"] } });
    cast(game, "skipNext");
    expect(game.state.replacements[0]).toMatchObject({
      controller: "p1",
      script: { duration: "untilYourNextTurn", endsAfterTurn: 5 },
    });
    cast(game, "warp");
    expect(game.state.replacements[0]!.script!.endsAfterTurn).toBe(4);
    endTurn(); // Turn 4: p1's Additional Turn.
    expect(game.state.replacements).toHaveLength(1);
    endTurn(); // Ends turn 4: the window expires.
    expect(game.state.replacements).toEqual([]);
  });
});

describe("determinism and the script schema", () => {
  it("the same intents give the same state", () => {
    const run = () => {
      const { game, endTurn } = makeGame({ p1: { hand: ["warp", "gift"] } });
      cast(game, "warp");
      cast(game, "gift");
      endTurn();
      endTurn();
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });

  it("is JSON-safe: the queue survives a serialization round trip", () => {
    const { game, endTurn } = makeGame({ p1: { hand: ["warp", "gift"] } });
    cast(game, "warp");
    cast(game, "gift");
    endTurn();
    const copy = JSON.parse(JSON.stringify(game.state)) as GameState;
    expect(copy.turn.extraTurn).toEqual({ after: "p1" });
    expect(copy.turn.extraTurns).toEqual(["p1"]);
    const { state } = applyIntent(copy, { type: "endTurn", seat: "p2" }, game.defs);
    expect(state.turn.turnPlayer).toBe("p1");
    expect(state.turn.extraTurn).toEqual({ after: "p1" });
  });

  it("accepts the step in a script and rejects a bad one", () => {
    const ok = (effect: unknown) =>
      cardScriptSchema.safeParse({ name: "x", abilities: [], effect }).success;
    expect(ok({ kind: "takeExtraTurn" })).toBe(true);
    expect(ok({ kind: "takeExtraTurn", who: "opponent" })).toBe(true);
    expect(ok({ kind: "takeExtraTurn", who: "everyone" })).toBe(false);
    expect(ok({ kind: "takeExtraTurn", extra: 1 })).toBe(false);
  });
});
