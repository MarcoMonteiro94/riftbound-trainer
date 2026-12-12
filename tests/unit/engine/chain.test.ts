import { produce, type Draft } from "immer";
import { beforeEach, describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  awardPriority,
  cardInstanceId,
  engineRules,
  finalizeOldest,
  IllegalIntentError,
  InternalEngineError,
  locateCard,
  markCleanup,
  pushPending,
  resolveNewest,
  runTasks,
  settleChain,
  turnState,
  type ChainItem,
  type ChainItemHandler,
  type EngineRules,
  type GameEvent,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type NewChainItem,
  type Seat,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

/* ---------------------------------------------------------------- */
/*  Fake chain items                                                */
/* ---------------------------------------------------------------- */

/** Each resolved fake item adds points to its controller (below the Victory Score), as a visible effect. */
const resolvedLog: string[] = [];

beforeEach(() => {
  resolvedLog.length = 0;
});

/** The fake item types, injected through the context (`EngineRules`), never registered. */
const FAKE_TYPES: Record<string, ChainItemHandler> = {
  fake: {
    resolve: (draft, item) => {
      resolvedLog.push(String(item.payload.label));
      draft.players[item.controller].points += 1;
    },
  },
  fakeUnit: {
    resolvesImmediately: () => true,
    resolve: (draft, item) => {
      resolvedLog.push(String(item.payload.label));
      // A unit-like item resolves onto the board (its controller's Base).
      draft.players[item.controller].points += 5;
    },
  },
  fakeReentrant: {
    resolve: (draft, item, ctx) => {
      if (item.payload.attempt === "finalize") finalizeOldest(draft, ctx);
      else resolveNewest(draft, ctx);
    },
  },
};

/** The test rules: the built-in item types plus the fakes (and `extra`). */
function testRules(extra: Record<string, ChainItemHandler> = {}): EngineRules {
  return engineRules({ itemTypes: { ...FAKE_TYPES, ...extra } });
}

const RULES = testRules();

function fake(controller: Seat, label: string, type = "fake"): NewChainItem {
  return { kind: "ability", controller, payload: { type, label } };
}

/** Add an item as the next issue's play intents will: push it, then run FEPR. */
function add(
  state: GameState,
  item: NewChainItem,
  rules: EngineRules = RULES,
): { state: GameState; events: GameEvent[] } {
  let events: GameEvent[] = [];
  const next = produce(state, (draft) => {
    pushPending(draft, item);
    events = settleChain(draft, { defs: DEFS, rules });
  });
  assertConservation(next);
  return { state: next, events };
}

function pass(state: GameState, seat: Seat, rules: EngineRules = RULES) {
  return applyIntent(state, { type: "passPriority", seat }, DEFS, rules);
}

function rejectionCode(state: GameState, intent: IntentInput): IllegalIntentCode | undefined {
  try {
    applyIntent(state, intent, DEFS, RULES);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return undefined;
}

const cleanupReasons = (events: GameEvent[]) =>
  events.flatMap((e) => (e.kind === "cleanup" ? e.reasons : []));

const labels = (state: GameState) =>
  state.chain.items.map((item: ChainItem) => String(item.payload.label));

/* ---------------------------------------------------------------- */
/*  Tests                                                           */
/* ---------------------------------------------------------------- */

describe("turnState and Priority in the Main Phase (307–313, 335)", () => {
  it("gives Priority to the Turn Player in a Neutral Open State with no chain", () => {
    const state = makeState();
    expect(state.chain.items).toEqual([]);
    expect(state.chain.priority).toBe(state.turn.turnPlayer);
    expect(turnState(state)).toEqual({ showdown: false, open: true });
  });

  it("awardPriority follows 312.2.a and 335: Turn Player in Main, nobody with Tasks pending", () => {
    const state = produce(makeState(), (draft) => {
      draft.chain.priority = null;
      awardPriority(draft);
    });
    expect(state.chain.priority).toBe("p1");

    const withTasks = produce(makeState(), (draft) => {
      draft.pendingTasks.push({ kind: "cleanup", special: null, reasons: ["boardChange"] });
      awardPriority(draft);
    });
    expect(withTasks.chain.priority).toBeNull();

    const outsideMain = produce(makeState(), (draft) => {
      draft.turn.phase = "draw";
      awardPriority(draft);
    });
    expect(outsideMain.chain.priority).toBeNull();
  });

  it("gives Priority to the Turn Player once a real game reaches its Main Phase", () => {
    const state = makeState();
    expect(applyIntent(state, { type: "endTurn", seat: "p1" }, DEFS).state.chain.priority).toBe(
      "p2",
    );
  });
});

describe("item types through the context", () => {
  it("fails on an item type the context does not know (no global registry)", () => {
    expect(() => add(makeState(), fake("p1", "A"), engineRules())).toThrow(InternalEngineError);
    expect(add(makeState(), fake("p1", "A")).state.chain.items).toHaveLength(1);
  });
});

describe("pushPending and Finalize (329, 337)", () => {
  it("closes the state, finalizes the item and gives Priority to its controller (337.4)", () => {
    const { state } = add(makeState(), fake("p1", "A"));
    expect(turnState(state)).toEqual({ showdown: false, open: false });
    expect(state.chain.items).toHaveLength(1);
    expect(state.chain.items[0]).toMatchObject({
      kind: "ability",
      controller: "p1",
      status: "finalized",
    });
    expect(state.chain.priority).toBe("p1");
    expect(state.chain.passes).toEqual([]);
  });

  it("finalizes Pending items in the order they were added (337.1.b)", () => {
    const state = produce(makeState(), (draft) => {
      pushPending(draft, fake("p1", "A"));
      pushPending(draft, fake("p2", "B"));
      const first = finalizeOldest(draft, { defs: DEFS, rules: RULES, events: [] });
      expect(first?.payload.label).toBe("A");
      expect(draft.chain.items.map((i) => i.status)).toEqual(["finalized", "pending"]);
      settleChain(draft, { defs: DEFS, rules: RULES });
    });
    expect(state.chain.items.map((i) => i.status)).toEqual(["finalized", "finalized"]);
    // 312.2.c / 337.4: the controller of the newest item.
    expect(state.chain.priority).toBe("p2");
  });

  it("puts a card item's card in the chain zone with a new id (124)", () => {
    const state = produce(makeState(), (draft) => {
      const id = pushPending(draft, {
        kind: "card",
        controller: "p1",
        sourceId: cardInstanceId("c3"),
        payload: { type: "fake", label: "card" },
      });
      expect(id).toBe(draft.chain.items[0]!.id);
      settleChain(draft, { defs: DEFS, rules: RULES });
    });
    const item = state.chain.items[0]!;
    expect(item.kind).toBe("card");
    expect(item.sourceId).not.toBe("c3");
    expect(locateCard(state, item.sourceId!)).toEqual({ zone: "chain" });
    expect(state.players.p1.hand).toEqual([]);
    assertConservation(state);
  });
});

describe("passPriority, Pass and Resolve (338–340)", () => {
  it("resolves the item after both players pass, then reopens with the Turn Player", () => {
    const added = add(makeState(), fake("p1", "A")).state;
    const afterP1 = pass(added, "p1");
    expect(afterP1.state.chain.priority).toBe("p2");
    expect(afterP1.state.chain.passes).toEqual(["p1"]);
    expect(resolvedLog).toEqual([]);

    const afterP2 = pass(afterP1.state, "p2");
    expect(resolvedLog).toEqual(["A"]);
    expect(afterP2.state.players.p1.points).toBe(1);
    expect(afterP2.state.chain.items).toEqual([]);
    expect(turnState(afterP2.state)).toEqual({ showdown: false, open: true });
    expect(afterP2.state.chain.priority).toBe("p1");
    expect(afterP2.state.chain.passes).toEqual([]);
    expect(afterP2.state.resolving).toBe(false);
  });

  it("resolves LIFO; then the controller of the newest item gets Priority (340.4)", () => {
    let state = add(makeState(), fake("p1", "A")).state;
    state = pass(state, "p1").state;
    // p2 responds with B.
    state = add(state, fake("p2", "B")).state;
    expect(state.chain.priority).toBe("p2");
    expect(state.chain.passes).toEqual([]);

    state = pass(state, "p2").state;
    state = pass(state, "p1").state;
    expect(resolvedLog).toEqual(["B"]);
    expect(labels(state)).toEqual(["A"]);
    expect(state.chain.priority).toBe("p1");
    expect(state.chain.passes).toEqual([]);

    // Two new passes are needed to resolve A.
    state = pass(state, "p1").state;
    expect(resolvedLog).toEqual(["B"]);
    expect(labels(state)).toEqual(["A"]);
    state = pass(state, "p2").state;
    expect(resolvedLog).toEqual(["B", "A"]);
    expect(state.chain.items).toEqual([]);
    expect(state.chain.priority).toBe("p1");
  });

  it("restarts the pass sequence when an item is added (339.1)", () => {
    let state = add(makeState(), fake("p1", "A")).state;
    state = pass(state, "p1").state;
    state = add(state, fake("p2", "B")).state;
    // p2 passes, then p1 adds an item instead of passing.
    state = pass(state, "p2").state;
    expect(state.chain.passes).toEqual(["p2"]);
    state = add(state, fake("p1", "C")).state;
    expect(state.chain.passes).toEqual([]);
    expect(state.chain.priority).toBe("p1");

    // p1's pass alone does not complete a sequence with p2's earlier pass.
    state = pass(state, "p1").state;
    expect(resolvedLog).toEqual([]);
    expect(state.chain.priority).toBe("p2");
    state = pass(state, "p2").state;
    expect(resolvedLog).toEqual(["C"]);
    expect(labels(state)).toEqual(["A", "B"]);
    expect(state.chain.priority).toBe("p2");
  });

  it("resolves a unit-like item right after it is finalized, without passing Priority (337.2)", () => {
    const { state } = add(makeState(), fake("p1", "U", "fakeUnit"));
    expect(resolvedLog).toEqual(["U"]);
    expect(state.players.p1.points).toBe(5);
    expect(state.chain.items).toEqual([]);
    expect(turnState(state).open).toBe(true);
    expect(state.chain.priority).toBe("p1");
    expect(state.chain.passes).toEqual([]);
  });

  it("an immediate item on top of a chain leaves Priority with the newest item's controller", () => {
    let state = add(makeState(), fake("p1", "A")).state;
    state = pass(state, "p1").state;
    state = add(state, fake("p2", "U", "fakeUnit")).state;
    expect(resolvedLog).toEqual(["U"]);
    expect(labels(state)).toEqual(["A"]);
    expect(state.chain.priority).toBe("p1");
  });

  it("moves a resolved card item's card to its owner's trash when the effect leaves it", () => {
    const added = produce(makeState(), (draft) => {
      pushPending(draft, {
        kind: "card",
        controller: "p1",
        sourceId: cardInstanceId("c3"),
        payload: { type: "fake", label: "spell" },
      });
      settleChain(draft, { defs: DEFS, rules: RULES });
    });
    const after = pass(pass(added, "p1").state, "p2").state;
    expect(after.chain.items).toEqual([]);
    expect(after.players.p1.trash).toHaveLength(1);
    assertConservation(after);
  });
});

describe("rejections and internal errors", () => {
  it("rejects passPriority from the player without Priority", () => {
    const state = add(makeState(), fake("p1", "A")).state;
    expect(rejectionCode(state, { type: "passPriority", seat: "p2" })).toBe("no_priority");
  });

  it("rejects passPriority with no chain and before the game starts", () => {
    expect(rejectionCode(makeState(), { type: "passPriority", seat: "p1" })).toBe("chain_empty");
    const setup = produce(makeState(), (draft) => {
      draft.status = { kind: "setup" };
      draft.chain.priority = null;
    });
    expect(rejectionCode(setup, { type: "passPriority", seat: "p1" })).toBe("game_not_started");
  });

  it("endTurn needs the Turn Player to hold Priority and an empty chain", () => {
    const withChain = add(makeState(), fake("p1", "A")).state;
    expect(rejectionCode(withChain, { type: "endTurn", seat: "p1" })).toBe("chain_not_empty");

    const noPriority = produce(makeState(), (draft) => {
      draft.chain.priority = null;
    });
    expect(rejectionCode(noPriority, { type: "endTurn", seat: "p1" })).toBe("no_priority");
  });

  it("throws an internal error when something tries to finalize or resolve during a resolution", () => {
    for (const attempt of ["finalize", "resolve"]) {
      const state = add(makeState(), {
        kind: "ability",
        controller: "p1",
        payload: { type: "fakeReentrant", attempt },
      }).state;
      const afterP1 = pass(state, "p1").state;
      expect(() => pass(afterP1, "p2")).toThrow(InternalEngineError);
      expect(() => pass(afterP1, "p2")).toThrow(/while another is resolving \(321\)/);
    }
  });

  it("throws an internal error for an item type nobody registered", () => {
    expect(() => add(makeState(), fake("p1", "X", "unknownType"))).toThrow(InternalEngineError);
  });

  it("refuses resolveNewest while an item is still pending", () => {
    expect(() =>
      produce(makeState(), (draft: Draft<GameState>) => {
        pushPending(draft, fake("p1", "A"));
        resolveNewest(draft, { defs: DEFS, rules: RULES, events: [] });
      }),
    ).toThrow(InternalEngineError);
  });
});

describe("Cleanups at the chain's triggers (319)", () => {
  it("emits cleanup events for the Open→Closed and Closed→Open transitions (319.1)", () => {
    const added = add(makeState(), fake("p1", "A"));
    expect(cleanupReasons(added.events)).toEqual(
      expect.arrayContaining(["openClosedTransition", "chainItemAdded", "chainItemFinalized"]),
    );

    const resolved = pass(pass(added.state, "p1").state, "p2");
    expect(resolved.events.some((e) => e.kind === "cleanup")).toBe(true);
    expect(cleanupReasons(resolved.events)).toEqual(
      expect.arrayContaining(["openClosedTransition", "chainItemRemoved"]),
    );
  });

  it("does not mark an Open↔Closed transition when the chain stays Closed", () => {
    let state = add(makeState(), fake("p1", "A")).state;
    state = pass(state, "p1").state;
    const second = add(state, fake("p2", "B"));
    expect(cleanupReasons(second.events)).not.toContain("openClosedTransition");
    const resolvedB = pass(pass(second.state, "p2").state, "p1");
    expect(cleanupReasons(resolvedB.events)).toContain("chainItemRemoved");
    expect(cleanupReasons(resolvedB.events)).not.toContain("openClosedTransition");
  });

  it("holds Cleanups during a resolution and runs them after it (321)", () => {
    const rules = testRules({
      fakeMarker: {
        resolve: (draft, _item, ctx) => {
          expect(draft.resolving).toBe(true);
          draft.cards[cardInstanceId("c5")]!.damage = 99;
          // A Cleanup marked mid-resolution only waits (321.1).
          markCleanup(draft, "statusChange");
          expect(runTasks(draft, { defs: ctx.defs, rules: ctx.rules })).toEqual([]);
          expect(draft.pendingTasks.length).toBeGreaterThan(0);
          expect(draft.cards[cardInstanceId("c5")]).toBeDefined();
        },
      },
    });
    const state = add(
      makeState(),
      { kind: "ability", controller: "p1", payload: { type: "fakeMarker" } },
      rules,
    ).state;
    const after = pass(pass(state, "p1", rules).state, "p2", rules);
    // The damaged unit died in the Cleanup that ran after the resolution.
    expect(after.events.some((e) => e.kind === "unitKilled")).toBe(true);
    expect(cleanupReasons(after.events)).toEqual(
      expect.arrayContaining(["statusChange", "chainItemRemoved"]),
    );
    expect(after.state.pendingTasks).toEqual([]);
  });
});
