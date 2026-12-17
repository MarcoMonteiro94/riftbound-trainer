import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  BUFF_COUNTER,
  cardInstanceId,
  DEFAULT_RULES,
  drawCards,
  locateCard,
  moveCard,
  projectState,
  resolveHandles,
  runSteps,
  STEP_HANDLERS,
  ZONE_STEP_HANDLERS,
  type CardInstanceId,
  type ExecutorFrame,
  type GameEvent,
  type GameState,
  type RunResult,
  type Step,
} from "@/lib/sim/engine";
import { stepSchema } from "@/lib/sim/scripts";
import { DEFS, makeState } from "./fixtures";

const id = cardInstanceId;

const FRAME: ExecutorFrame = {
  source: id("c5"),
  controller: "p1",
  bindings: {},
  targets: {},
  modes: [],
};

function start(
  steps: readonly Step[],
  setup: (draft: Draft<GameState>) => void = () => {},
  frame: Partial<ExecutorFrame> = {},
): { state: GameState; result: RunResult } {
  let result: RunResult | undefined;
  const base = produce(makeState(), setup);
  const state = produce(base, (draft) => {
    result = runSteps(draft, { ...FRAME, ...frame }, steps, {
      defs: DEFS,
      rules: DEFAULT_RULES,
      events: [],
    });
  });
  return { state, result: result! };
}

function decide(state: GameState, answer: unknown): { state: GameState; events: GameEvent[] } {
  const decision = state.pendingDecision!;
  const applied = applyIntent(
    state,
    resolveHandles(state, decision.seat, {
      type: "decide",
      seat: decision.seat,
      decisionId: decision.id,
      answer,
    }),
    DEFS,
    DEFAULT_RULES,
  );
  return { state: applied.state, events: [...applied.events] };
}

/** The executor run saved in the pending decision (to read its bindings). */
function savedBindings(state: GameState): Record<string, unknown> {
  const resume = state.pendingDecision!.resume as { frame: { frame: { bindings: object } } };
  return resume.frame.frame.bindings as Record<string, unknown>;
}

/** Adds p1 cards `ids` (of def `defId`) to `zone`. */
function addCards(
  draft: Draft<GameState>,
  zone: "mainDeck" | "hand" | "trash",
  ids: readonly string[],
  defId = "unit",
): void {
  const d = draft as unknown as {
    cards: Record<string, unknown>;
    players: { p1: Record<string, string[]> };
  };
  for (const cid of ids) {
    d.cards[cid] = {
      id: cid,
      defId,
      owner: "p1",
      controller: "p1",
      exhausted: false,
      damage: 0,
      damageBy: {},
      lastDamage: null,
    };
    d.players.p1[zone]!.push(cid);
  }
}

const kinds = (events: readonly GameEvent[]) => events.map((event) => event.kind);

describe("zone step handlers", () => {
  it("are built into STEP_HANDLERS", () => {
    for (const kind of [
      "draw",
      "discard",
      "recycle",
      "banish",
      "returnToHand",
      "reveal",
      "look",
      "predict",
      "burn",
    ]) {
      expect(STEP_HANDLERS[kind]).toBe(ZONE_STEP_HANDLERS[kind]);
      expect(DEFAULT_RULES.stepHandlers[kind]).toBeDefined();
    }
  });

  it("validate as script steps (Zod)", () => {
    const steps = [
      { kind: "draw", amount: 2, bind: "drawn" },
      { kind: "discard", amount: { upTo: 1 }, random: true },
      { kind: "recycle", target: { bound: "it" } },
      { kind: "banish", target: { type: "unit", zone: "trash" }, amount: 1 },
      { kind: "returnToHand", target: "self" },
      { kind: "reveal", amount: 1 },
      { kind: "look", who: "opponent", amount: 3, bind: "seen" },
      { kind: "predict", amount: 2 },
      { kind: "burn", amount: 3 },
    ];
    for (const step of steps) expect(stepSchema.safeParse(step).success).toBe(true);
    expect(stepSchema.safeParse({ kind: "draw" }).success).toBe(false);
    expect(stepSchema.safeParse({ kind: "reveal" }).success).toBe(false);
    expect(stepSchema.safeParse({ kind: "burn", amount: 1, extra: 1 }).success).toBe(false);
  });
});

describe("draw (414)", () => {
  it("draw 2 draws from the top into hand and binds the new ids", () => {
    const { state, result } = start([{ kind: "draw", amount: 2, bind: "drawn" }]);
    expect(state.players.p1.mainDeck).toEqual([]);
    expect(state.players.p1.hand).toHaveLength(3);
    const drew = result.events.find((event) => event.kind === "drew");
    expect(drew).toMatchObject({ seat: "p1" });
    expect(
      (drew as { cards: readonly CardInstanceId[] }).cards.every((c) =>
        state.players.p1.hand.includes(c),
      ),
    ).toBe(true);
  });

  it("draw 2 with 1 card in the deck draws 1 and burns out, like drawCards (#7)", () => {
    const setup = (draft: Draft<GameState>) => {
      draft.players.p1.mainDeck = [id("c1")];
      delete draft.cards[id("c2")];
    };
    const { state, result } = start([{ kind: "draw", amount: 2 }], setup);
    const reference = produce(produce(makeState(), setup), (draft: Draft<GameState>) => {
      drawCards(draft, "p1", 2, DEFAULT_RULES, []);
    });
    expect(state.players.p1.hand).toHaveLength(2);
    expect(kinds(result.events)).toContain("burnOut");
    expect(state.players).toEqual(reference.players);
    expect(state.players.p2.points).toBeGreaterThan(0);
  });

  it("who: opponent makes the opponent draw", () => {
    const { state } = start([{ kind: "draw", who: "opponent", amount: 1 }]);
    expect(state.players.p2.hand).toHaveLength(2);
    expect(state.players.p1.hand).toHaveLength(1);
  });
});

describe("discard (423)", () => {
  const setup = (draft: Draft<GameState>) => addCards(draft, "hand", ["c20"]);

  it("discard 1 asks chooseObjects over the hand; the card goes to the trash with a new id bound to it", () => {
    const { state, result } = start(
      [
        { kind: "discard", amount: 1, bind: "it" },
        { kind: "banish", target: { bound: "it" }, bind: "gone" },
      ],
      setup,
    );
    expect(result.suspended).toMatchObject({ seat: "p1", kind: "chooseObjects" });
    expect([...result.suspended!.options].sort()).toEqual(["c20", "c3"]);
    expect(result.suspended!.params).toEqual({ min: 1, max: 1, action: "discard" });

    const after = decide(state, ["c20"]).state;
    // The trash card was banished through the binding `it`, so `it` named the trash id.
    expect(after.players.p1.hand).toEqual([id("c3")]);
    expect(after.cards[id("c20")]).toBeUndefined();
    expect(after.players.p1.banishment).toHaveLength(1);
    expect(after.players.p1.trash).toEqual([]);
  });

  it("binds the new trash id and emits discarded", () => {
    const { state } = start(
      [
        { kind: "discard", amount: 1, bind: "it" },
        { kind: "may", step: { kind: "draw", amount: 0 } },
      ],
      setup,
    );
    const { state: after, events } = decide(state, ["c20"]);
    const trashId = after.players.p1.trash[0]!;
    expect(trashId).not.toBe(id("c20"));
    expect(savedBindings(after).it).toEqual([trashId]);
    expect(events).toContainEqual({
      kind: "discarded",
      seat: "p1",
      cards: [trashId],
      random: false,
    });
  });

  it("the discarding player chooses (who: opponent)", () => {
    const { result } = start([{ kind: "discard", who: "opponent", amount: 1 }], (draft) => {
      draft.players.p2.hand.push(id("c8"));
      draft.players.p2.base = [];
    });
    expect(result.suspended).toMatchObject({ seat: "p2", kind: "chooseObjects" });
  });

  it("a filter narrows the hand cards offered", () => {
    const { result } = start([{ kind: "discard", amount: 1, filter: { type: "rune" } }], (draft) =>
      addCards(draft, "hand", ["c20", "c21"], "rune"),
    );
    expect(result.suspended).toMatchObject({ kind: "chooseObjects" });
    expect([...result.suspended!.options].sort()).toEqual(["c20", "c21"]);
  });

  it("random with up to N discards N at random", () => {
    const { state } = start([{ kind: "discard", amount: { upTo: 1 }, random: true }], setup);
    expect(state.players.p1.hand).toHaveLength(1);
    expect(state.players.p1.trash).toHaveLength(1);
  });

  it("random discards with the rng, without a decision, deterministically", () => {
    const run = () => start([{ kind: "discard", amount: 1, random: true }], setup);
    const { state, result } = run();
    expect(result.suspended).toBeUndefined();
    expect(state.players.p1.hand).toHaveLength(1);
    expect(state.players.p1.trash).toHaveLength(1);
    expect(state.rng).not.toEqual(makeState().rng);
    expect(run().state).toEqual(state);
  });
});

describe("recycle (417)", () => {
  const twoInTrash = (draft: Draft<GameState>) => {
    addCards(draft, "trash", ["c20"]);
    addCards(draft, "trash", ["c21"], "zeroUnit");
  };
  const defsOf = (state: GameState, ids: readonly CardInstanceId[]) =>
    ids.map((cid) => state.cards[cid]!.defId);

  it("recycling 2 cards asks the owner orderItems; the bottom of the deck follows the order", () => {
    const steps: Step[] = [
      { kind: "recycle", target: { type: "unit", zone: "trash", controller: "friendly" } },
    ];
    const { state, result } = start(steps, twoInTrash);
    expect(result.suspended).toMatchObject({ seat: "p1", kind: "orderItems" });
    expect([...result.suspended!.options].sort()).toEqual(["c20", "c21"]);

    const { state: after, events } = decide(state, ["c21", "c20"]);
    const deck = after.players.p1.mainDeck;
    expect(deck).toHaveLength(4);
    expect(deck.slice(0, 2)).toEqual([id("c1"), id("c2")]);
    // New objects (124), in the chosen order: c21 (zeroUnit) above c20 (unit) at the very bottom.
    expect(deck.slice(2)).not.toContain(id("c20"));
    expect(deck.slice(2)).not.toContain(id("c21"));
    expect(defsOf(after, deck.slice(2))).toEqual(["zeroUnit", "unit"]);
    expect(after.players.p1.trash).toEqual([]);
    expect(events).toContainEqual({ kind: "recycled", seat: "p1", count: 2 });
    expect(() => assertConservation(after)).not.toThrow();

    // The other order gives the other bottom.
    const reversed = decide(start(steps, twoInTrash).state, ["c20", "c21"]).state;
    expect(defsOf(reversed, reversed.players.p1.mainDeck.slice(2))).toEqual(["unit", "zeroUnit"]);
  });

  it("a rune goes to the Rune Deck and a main card to the Main Deck, each group ordered", () => {
    const { state, result } = start(
      [{ kind: "recycle", target: { bound: "x" } }],
      (draft) => {
        addCards(draft, "trash", ["c20", "c21"]);
        addCards(draft, "trash", ["c22", "c23"], "rune");
      },
      { bindings: { x: [id("c20"), id("c22"), id("c21"), id("c23")] } },
    );
    expect(result.suspended).toMatchObject({ kind: "orderItems", options: ["c20", "c21"] });
    // Survives a JSON round trip between the two decisions.
    const second = decide(JSON.parse(JSON.stringify(state)) as GameState, ["c21", "c20"]).state;
    expect(second.pendingDecision).toMatchObject({ kind: "orderItems", options: ["c22", "c23"] });
    const after = decide(second, ["c23", "c22"]).state;
    expect(after.players.p1.mainDeck).toHaveLength(4);
    expect(after.players.p1.runeDeck).toHaveLength(3);
    expect(after.players.p1.trash).toEqual([]);
    expect(() => assertConservation(after)).not.toThrow();
  });

  it("a single card needs no order", () => {
    const { state, result } = start([{ kind: "recycle", target: { bound: "x" } }], () => {}, {
      bindings: { x: [id("c3")] },
    });
    expect(result.suspended).toBeUndefined();
    expect(state.players.p1.hand).toEqual([]);
    expect(state.players.p1.mainDeck).toHaveLength(3);
  });
});

describe("banish (428)", () => {
  it("a buffed unit goes to Banishment with a new id and without the buff (705)", () => {
    const { state, result } = start(
      [{ kind: "banish", target: { bound: "target" }, bind: "it" }],
      (draft) => {
        // A Buff is a `buff` counter (701–705); a stored Might effect too.
        draft.cards[id("c5")]!.counters = { [BUFF_COUNTER]: 1 };
        draft.effects.push({
          id: "effect:0",
          timestamp: 0,
          sourceId: id("c5"),
          target: id("c5"),
          layer: 4,
          op: { kind: "modifyMight", amount: 2 },
          duration: "thisTurn",
        });
      },
      { targets: { target: [id("c5")] } },
    );
    const banished = state.players.p1.banishment;
    expect(banished).toHaveLength(1);
    expect(banished[0]).not.toBe(id("c5"));
    expect(state.players.p1.base).toEqual([]);
    expect(state.effects).toEqual([]);
    expect(state.cards[banished[0]!]).toMatchObject({ defId: "unit", damage: 0, exhausted: false });
    expect(state.cards[banished[0]!]!.counters).toBeUndefined();
    expect(result.events).toContainEqual({
      kind: "banished",
      card: id("c5"),
      owner: "p1",
      banishedId: banished[0],
      by: "p1",
    });
    expect(kinds(result.events)).not.toContain("unitKilled");
    expect(state.pendingTasks).toContainEqual(
      expect.objectContaining({
        kind: "cleanup",
        reasons: expect.arrayContaining(["boardChange"]),
      }),
    );
  });

  it("a card in the trash is banished too", () => {
    const { state } = start(
      [{ kind: "banish", target: { type: "unit", zone: "trash" }, amount: 1 }],
      (draft) => addCards(draft, "trash", ["c20"]),
    );
    expect(state.players.p1.trash).toEqual([]);
    expect(state.players.p1.banishment).toHaveLength(1);
    expect(state.players.p1.banishment[0]).not.toBe(id("c20"));
  });
});

describe("returnToHand", () => {
  it("returns a unit on the board to its owner's hand as a new object", () => {
    const { state, result } = start([{ kind: "returnToHand", target: "self" }]);
    expect(state.players.p1.base).toEqual([]);
    expect(state.players.p1.hand).toHaveLength(2);
    expect(kinds(result.events)).toContain("returnedToHand");
  });
});

describe("reveal, look (425)", () => {
  it("reveal 1 shows the top card to everyone and leaves it there", () => {
    const { state, result } = start([{ kind: "reveal", amount: 1, bind: "shown" }]);
    expect(state.players.p1.mainDeck).toEqual([id("c1"), id("c2")]);
    expect(result.events).toContainEqual({
      kind: "revealed",
      seat: "p1",
      cards: [id("c1")],
      defIds: ["unit"],
    });
  });

  it("look exposes only the seen top card to its viewer and preserves the opponent view", () => {
    const before = makeState();
    const { state } = start([{ kind: "look", amount: 1 }]);
    const own = projectState(state, "p1");
    expect(own.cards[id("c1")]?.defId).toBe("unit");
    expect(own.players.p1.mainDeck).toContain(id("c1"));
    expect(own.cards[id("c2")]).toBeUndefined();
    expect(projectState(state, "p2")).toEqual(projectState(before, "p2"));
    expect(() => assertConservation(own)).not.toThrow();
    const intent = { type: "decide", seat: "p1", decisionId: "test", answer: ["c1"] } as const;
    expect(resolveHandles(state, "p1", intent)).toEqual(intent);
    expect(() => resolveHandles(state, "p2", intent)).toThrow("Unknown card reference");
  });

  it("keeps observations per player and clears them when a hidden card gets a new id", () => {
    const { state } = start([{ kind: "look", amount: 1 }]);
    const both = produce(state, (draft) => {
      runSteps(
        draft,
        { ...FRAME, controller: "p2" },
        [{ kind: "look", who: "opponent", amount: 1 }],
        { defs: DEFS, rules: DEFAULT_RULES, events: [] },
      );
    });
    for (const seat of ["p1", "p2"] as const) {
      expect(projectState(both, seat).cards[id("c1")]?.defId).toBe("unit");
      expect(projectState(both, seat).cards[id("c2")]).toBeUndefined();
    }
    let renewed = id("");
    const moved = produce(both, (draft) => {
      renewed = moveCard(draft, id("c1"), { zone: "hand", seat: "p1" });
    });
    expect(renewed).not.toBe(id("c1"));
    expect(moved.cards[renewed]?.seenBy).toBeUndefined();
    expect(projectState(moved, "p2").cards[renewed]).toBeUndefined();
    const recycled = produce(moved, (draft) => {
      renewed = moveCard(draft, renewed, { zone: "mainDeck", seat: "p1", position: "top" });
    });
    for (const seat of ["p1", "p2"] as const) {
      expect(projectState(recycled, seat).cards[renewed]).toBeUndefined();
    }
  });

  it("look binds the top cards for later steps; its event carries them privately", () => {
    const { state, result } = start([
      { kind: "look", amount: 2, bind: "seen" },
      { kind: "banish", target: { bound: "seen" }, amount: 1 },
    ]);
    expect(result.events).toContainEqual({
      kind: "looked",
      seat: "p1",
      owner: "p1",
      count: 2,
      cards: ["c1", "c2"],
    });
    expect(result.suspended).toMatchObject({ seat: "p1", kind: "chooseObjects" });
    expect(result.suspended!.options).toEqual(["c1", "c2"]);
    const opponent = JSON.stringify(projectState(state, "p2"));
    expect(opponent).not.toMatch(/"c1"|"c2"/);
    const own = projectState(state, "p1");
    const after = decide(state, [own.pendingDecision!.options[0]]).state;
    expect(after.pendingDecision).toBeNull();
    expect(after.players.p1.banishment).toHaveLength(1);
  });
});

describe("predict (437)", () => {
  const setup = (draft: Draft<GameState>) => addCards(draft, "mainDeck", ["c20", "c21"]);

  it("predict 2: the player chooses what to recycle and orders the rest on top", () => {
    // Deck: c1 c2 c20 c21. Predict 2 looks at c1, c2; both are kept, c2 on top.
    const { state, result } = start([{ kind: "predict", amount: 2 }], setup);
    expect(result.suspended).toMatchObject({ seat: "p1", kind: "chooseObjects" });
    expect(result.suspended!.options).toEqual(["c1", "c2"]);
    expect(result.suspended!.params).toEqual({ min: 0, max: 2, action: "recycle" });

    const opponent = JSON.stringify(projectState(state, "p2"));
    expect(opponent).not.toMatch(/"c1"|"c2"/);
    expect(projectState(state, "p2").pendingDecision!.options).toEqual([null, null]);

    const kept = decide(state, []).state;
    expect(kept.pendingDecision).toMatchObject({ seat: "p1", kind: "orderItems" });
    expect(JSON.stringify(projectState(kept, "p2"))).not.toMatch(/"c1"|"c2"/);
    const { state: after, events } = decide(kept, ["c2", "c1"]);
    expect(after.players.p1.mainDeck).toEqual([id("c2"), id("c1"), id("c20"), id("c21")]);
    expect(events).toContainEqual({ kind: "predicted", seat: "p1", count: 2, recycled: 0 });
  });

  it("predict 2 recycling one: it goes to the bottom as a new object, the other stays on top", () => {
    const { state } = start([{ kind: "predict", amount: 2, bind: "gone" }], setup);
    const own = projectState(state, "p1");
    expect(own.pendingDecision!.options).toEqual(["c1", "c2"]);
    const { state: after, events } = decide(state, [own.pendingDecision!.options[0]]);
    expect(projectState(after, "p1").cards[id("c2")]?.defId).toBe("unit");
    expect(after.pendingDecision).toBeNull();
    const deck = after.players.p1.mainDeck;
    expect(deck.slice(0, 3)).toEqual([id("c2"), id("c20"), id("c21")]);
    expect(deck).toHaveLength(4);
    expect(deck[3]).not.toBe(id("c1"));
    expect(after.cards[deck[3]!]!.seenBy).toBeUndefined();
    expect(projectState(after, "p1").cards[deck[3]!]).toBeUndefined();
    expect(locateCard(after, deck[3]!)).toEqual({ zone: "mainDeck", seat: "p1" });
    expect(events).toContainEqual({ kind: "predicted", seat: "p1", count: 2, recycled: 1 });
  });

  it("predict 2 recycling both asks their bottom order", () => {
    const { state } = start([{ kind: "predict", amount: 2 }], (draft) => {
      setup(draft);
      draft.cards[id("c2")]!.defId = "zeroUnit";
    });
    const ordering = decide(state, ["c1", "c2"]).state;
    expect(ordering.pendingDecision).toMatchObject({ kind: "orderItems" });
    const { state: after, events } = decide(ordering, ["c2", "c1"]);
    const deck = after.players.p1.mainDeck;
    expect(deck.slice(0, 2)).toEqual([id("c20"), id("c21")]);
    expect(deck).toHaveLength(4);
    expect(deck.slice(2).map((cid) => after.cards[cid]!.defId)).toEqual(["zeroUnit", "unit"]);
    expect(events).toContainEqual({ kind: "recycled", seat: "p1", count: 2 });
  });
});

describe("burn (441)", () => {
  it("burn 3 with 2 cards in the deck burns 2 and burns out (432.1.b), then completes (432.2.d)", () => {
    const { state, result } = start([{ kind: "burn", amount: 3, bind: "burned" }]);
    const order = kinds(result.events);
    expect(order).toContain("burnOut");
    // The Burn Out recycled the 2 burned cards (the trash was empty before).
    expect(result.events).toContainEqual({
      kind: "burnOut",
      seat: "p1",
      recycled: 2,
      pointTo: "p2",
    });
    expect(state.players.p2.points).toBe(1);
    // 432.2.d: the third card is burned from the refilled deck.
    expect(state.players.p1.trash).toHaveLength(1);
    expect(state.players.p1.mainDeck).toHaveLength(1);
    expect(order.indexOf("burned")).toBeLessThan(order.indexOf("burnOut"));
    expect(() => assertConservation(state)).not.toThrow();
  });

  it("burn with an empty deck and trash burns out again (432.3)", () => {
    const { state, result } = start([{ kind: "burn", amount: 1 }], (draft) => {
      draft.players.p1.mainDeck = [];
      delete draft.cards[id("c1")];
      delete draft.cards[id("c2")];
    });
    expect(kinds(result.events)).toContain("burnOut");
    expect(kinds(result.events)).not.toContain("burned");
    expect(state.players.p2.points).toBeGreaterThan(0);
  });

  it("burn 1 puts the top card in the trash", () => {
    const { state, result } = start([{ kind: "burn", amount: 1 }]);
    expect(state.players.p1.mainDeck).toEqual([id("c2")]);
    expect(state.players.p1.trash).toHaveLength(1);
    expect(kinds(result.events)).not.toContain("burnOut");
  });
});
