import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  assertConservation,
  cardInstanceId,
  chainItemId,
  ConservationError,
  controllerOf,
  createGame,
  isOccupied,
  isOpen,
  isUncontrolled,
  locationOf,
  markCleanup,
  moveCard,
  placeUnit,
  runTasks,
  SEATS,
  unitsAt,
  validUnitPlayLocations,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type Location,
  type Seat,
} from "@/lib/sim/engine";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

const id = cardInstanceId;

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  gear: {
    id: "gear",
    name: "Test Gear",
    type: "gear",
    domains: [],
    energyCost: 0,
    powerCost: [],
    tags: [],
  },
};

/** `makeState`'s battlefield (owned by p1), p1's unit in base and p2's unit in base. */
const BF = id("c9");
const P1_UNIT = id("c5");
const P2_UNIT = id("c8");
/** p1's hand card (a unit). */
const P1_HAND = id("c3");
const AT_BF: Location = { kind: "battlefield", id: BF };

function edit(state: GameState, fn: (draft: Draft<GameState>) => unknown): GameState {
  return produce(state, (draft) => {
    fn(draft);
  });
}

/** Run `fn` on a draft of `state`, then the queued Tasks; returns the next state and the events. */
function runOn(
  state: GameState,
  fn: (draft: Draft<GameState>) => void,
): { state: GameState; events: GameEvent[] } {
  let events: GameEvent[] = [];
  const next = produce(state, (draft) => {
    fn(draft);
    events = runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES });
  });
  return { state: next, events };
}

/** `makeState` with its battlefield controlled by `seat`. */
function controlledBy(seat: Seat | null, state: GameState = makeState()): GameState {
  return edit(state, (draft) => {
    draft.battlefields[0]!.controller = seat;
  });
}

/** A card of `defId` owned by `owner`, put in `owner`'s hand (test helper). */
function addToHand(state: GameState, cardId: string, defId: string, owner: Seat): GameState {
  return edit(state, (draft) => {
    const cid = id(cardId);
    draft.cards[cid] = {
      id: cid,
      defId,
      owner,
      controller: owner,
      exhausted: false,
      damage: 0,
      damageBy: {},
      lastDamage: null,
    };
    draft.players[owner].hand.push(cid);
  });
}

/** Hide a card at the battlefield: test helper for the Facedown Zone (Hide is Phase 3). */
function hide(draft: Draft<GameState>, card: CardInstanceId, controller: Seat): CardInstanceId {
  return moveCard(draft, card, { zone: "facedown", battlefield: 0 }, { controller });
}

/* ---------------------------------------------------------------- */
/*  Setup                                                           */
/* ---------------------------------------------------------------- */

function def(defId: string, type: CardDefinition["type"]): CardDefinition {
  return { id: defId, name: defId, type, domains: [], energyCost: 0, powerCost: [], tags: [] };
}

function setupDefs(): CardDefinitionMap {
  const defs: Record<string, CardDefinition> = {};
  for (const seat of SEATS) {
    defs[`${seat}-legend`] = def(`${seat}-legend`, "legend");
    defs[`${seat}-champion`] = def(`${seat}-champion`, "unit");
    for (let i = 0; i < 8; i++) defs[`${seat}-m${i}`] = def(`${seat}-m${i}`, "unit");
    for (let i = 0; i < 12; i++) defs[`${seat}-r${i}`] = def(`${seat}-r${i}`, "rune");
    for (let i = 0; i < 3; i++) defs[`${seat}-bf${i}`] = def(`${seat}-bf${i}`, "battlefield");
  }
  return defs;
}

function newGame(seed: number): GameState {
  const deck = (seat: Seat) => ({
    legend: `${seat}-legend`,
    champion: `${seat}-champion`,
    mainDeck: Array.from({ length: 8 }, (_, i) => `${seat}-m${i}`),
    runeDeck: Array.from({ length: 12 }, (_, i) => `${seat}-r${i}`),
    battlefields: [0, 1, 2].map((i) => `${seat}-bf${i}`),
  });
  return createGame(
    { seed, mode: "duel", players: { p1: deck("p1"), p2: deck("p2") } },
    setupDefs(),
  );
}

describe("battlefields after setup (113, 487.5, 170)", () => {
  it("are uncontrolled, not Contested and open, each owned by the player who put it in", () => {
    for (const seed of [1, 2, 3]) {
      const state = newGame(seed);
      expect(state.battlefields).toHaveLength(2);
      for (const bf of state.battlefields) {
        expect(bf.controller).toBeNull();
        expect(bf.contestedBy).toBeNull();
        expect(bf.staged).toEqual({ showdown: false, combat: false });
        expect(bf.owner).toBe(state.cards[bf.card]!.owner);
        expect(controllerOf(state, bf.card)).toBeNull();
        expect(isUncontrolled(state, bf.card)).toBe(true);
        expect(isOccupied(state, bf.card)).toBe(false);
        expect(isOpen(state, bf.card)).toBe(true);
      }
      expect(state.battlefields.map((bf) => bf.owner).sort()).toEqual(["p1", "p2"]);
    }
  });
});

/* ---------------------------------------------------------------- */
/*  placeUnit and Contested (190.3.a.1)                             */
/* ---------------------------------------------------------------- */

describe("placeUnit (190.3.a.1, 197-200)", () => {
  it("applies Contested for p1 at an uncontrolled battlefield; it becomes occupied and not open", () => {
    const state = edit(makeState(), (draft) => placeUnit(draft, P1_UNIT, AT_BF));
    const bf = state.battlefields[0]!;
    expect(bf.units).toEqual([P1_UNIT]);
    expect(state.players.p1.base).not.toContain(P1_UNIT);
    expect(bf.contestedBy).toBe("p1");
    expect(isOccupied(state, BF)).toBe(true);
    expect(isOpen(state, BF)).toBe(false);
    expect(isUncontrolled(state, BF)).toBe(true);
    expect(locationOf(state, P1_UNIT)).toEqual(AT_BF);
    expect(unitsAt(state, DEFS, AT_BF)).toEqual([P1_UNIT]);
    assertConservation(state);
  });

  it("does not apply Contested at a battlefield the unit's controller already controls", () => {
    const state = edit(controlledBy("p1"), (draft) => placeUnit(draft, P1_UNIT, AT_BF));
    expect(state.battlefields[0]!.contestedBy).toBeNull();
    expect(state.battlefields[0]!.units).toEqual([P1_UNIT]);
  });

  it("does not replace a Contested status already applied", () => {
    const state = edit(makeState(), (draft) => {
      placeUnit(draft, P1_UNIT, AT_BF);
      placeUnit(draft, P2_UNIT, AT_BF);
    });
    expect(state.battlefields[0]!.contestedBy).toBe("p1");
  });

  it("applies Contested for the opponent at a battlefield p1 controls", () => {
    const state = edit(controlledBy("p1"), (draft) => placeUnit(draft, P2_UNIT, AT_BF));
    expect(state.battlefields[0]!.contestedBy).toBe("p2");
  });

  it("marks a Cleanup: moveCompleted from the board, boardChange from a non-board zone", () => {
    const fromBase = edit(makeState(), (draft) => placeUnit(draft, P1_UNIT, AT_BF));
    expect(fromBase.pendingTasks).toEqual([
      { kind: "cleanup", special: null, reasons: ["moveCompleted"] },
    ]);
    let placed: CardInstanceId | undefined;
    const fromHand = edit(controlledBy("p1"), (draft) => {
      placed = placeUnit(draft, P1_HAND, AT_BF, { controller: "p1" });
    });
    expect(placed).not.toBe(P1_HAND); // 124: a new object
    expect(fromHand.battlefields[0]!.units).toEqual([placed]);
    expect(fromHand.pendingTasks).toEqual([
      { kind: "cleanup", special: null, reasons: ["boardChange"] },
    ]);
  });

  it("puts a unit in its controller's base", () => {
    const state = edit(makeState(), (draft) => {
      placeUnit(draft, P1_UNIT, AT_BF);
      placeUnit(draft, P1_UNIT, { kind: "base", seat: "p1" });
    });
    expect(state.players.p1.base).toEqual([P1_UNIT]);
    expect(locationOf(state, P1_UNIT)).toEqual({ kind: "base", seat: "p1" });
    expect(unitsAt(state, DEFS, { kind: "base", seat: "p1" })).toEqual([P1_UNIT]);
  });

  it("throws for an unknown battlefield", () => {
    expect(() =>
      edit(makeState(), (draft) =>
        placeUnit(draft, P1_UNIT, { kind: "battlefield", id: id("nope") }),
      ),
    ).toThrow(ConservationError);
  });
});

describe("unitsAt and locationOf", () => {
  it("lists only units in a base, not its runes or gear", () => {
    const state = edit(makeState(), (draft) => {
      const rune = draft.players.p1.runeDeck.shift()!;
      draft.players.p1.base.push(rune);
    });
    expect(state.players.p1.base).toHaveLength(2);
    expect(unitsAt(state, DEFS, { kind: "base", seat: "p1" })).toEqual([P1_UNIT]);
  });

  it("is null for a card off the board or a battlefield card", () => {
    expect(locationOf(makeState(), P1_HAND)).toBeNull();
    expect(locationOf(makeState(), BF)).toBeNull();
  });
});

/* ---------------------------------------------------------------- */
/*  validUnitPlayLocations (355.2.a)                                */
/* ---------------------------------------------------------------- */

describe("validUnitPlayLocations (355.2.a)", () => {
  it("is p1's base plus the battlefields p1 controls", () => {
    const state = edit(makeState(), (draft) => {
      const card = id("bf2");
      draft.cards[card] = {
        id: card,
        defId: "battlefield",
        owner: "p2",
        controller: "p2",
        exhausted: false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      draft.battlefields.push({
        card,
        owner: "p2",
        controller: "p1",
        contestedBy: null,
        units: [],
        gear: [],
        facedown: null,
        staged: { showdown: false, combat: false },
      });
    });
    expect(validUnitPlayLocations(state, "p1")).toEqual([
      { kind: "base", seat: "p1" },
      { kind: "battlefield", id: id("bf2") },
    ]);
    expect(validUnitPlayLocations(state, "p2")).toEqual([{ kind: "base", seat: "p2" }]);
    const both = controlledBy("p1", state);
    expect(validUnitPlayLocations(both, "p1")).toEqual([
      { kind: "base", seat: "p1" },
      { kind: "battlefield", id: BF },
      { kind: "battlefield", id: id("bf2") },
    ]);
  });
});

/* ---------------------------------------------------------------- */
/*  Cleanup step 4: losing control (323.5, 190.4)                   */
/* ---------------------------------------------------------------- */

describe("Cleanup step 4: control of battlefields (323.5, 190.4.c)", () => {
  it("removes control from p1 with no units there when the chain is empty (Open State)", () => {
    const { state, events } = runOn(controlledBy("p1"), (draft) =>
      markCleanup(draft, "boardChange"),
    );
    expect(state.battlefields[0]!.controller).toBeNull();
    expect(events).toContainEqual({ kind: "battlefieldControlLost", battlefield: BF, seat: "p1" });
  });

  it("keeps control while the chain is not empty (Closed State)", () => {
    const closed = edit(controlledBy("p1"), (draft) => {
      const card = draft.players.p1.hand.shift()!;
      draft.chain.items.push({
        id: chainItemId("ch99"),
        kind: "card",
        controller: "p1",
        status: "finalized",
        sourceId: card,
        payload: { type: "spell" },
      });
    });
    const { state } = runOn(closed, (draft) => markCleanup(draft, "boardChange"));
    expect(state.battlefields[0]!.controller).toBe("p1");
  });

  it("keeps control while p1 has a unit there (190.4.a)", () => {
    const held = edit(controlledBy("p1"), (draft) => placeUnit(draft, P1_UNIT, AT_BF));
    const { state } = runOn(held, () => {});
    expect(state.battlefields[0]!.controller).toBe("p1");
    expect(state.battlefields[0]!.contestedBy).toBeNull();
  });

  it("only counts units p1 controls: p1 loses control with only p2's unit there", () => {
    const state0 = edit(controlledBy("p1"), (draft) => placeUnit(draft, P2_UNIT, AT_BF));
    const { state } = runOn(state0, () => {});
    // Intermediate Phase 1 state: uncontrolled and still Contested by p2 until a Showdown (Phase 2).
    expect(state.battlefields[0]!.controller).toBeNull();
    expect(state.battlefields[0]!.contestedBy).toBe("p2");
  });

  it("trashes the facedown card in the same Cleanup that control is lost (107.3.d, 323.6.a)", () => {
    let hidden: CardInstanceId | undefined;
    const state0 = edit(controlledBy("p1"), (draft) => {
      hidden = hide(draft, P1_HAND, "p1");
    });
    expect(state0.battlefields[0]!.facedown).toBe(hidden);
    const { state, events } = runOn(state0, (draft) => markCleanup(draft, "boardChange"));
    const bf = state.battlefields[0]!;
    expect(bf.controller).toBeNull();
    expect(bf.facedown).toBeNull();
    expect(state.players.p1.trash).toHaveLength(1);
    const trashId = state.players.p1.trash[0]!;
    expect(trashId).not.toBe(hidden); // 124: a new object
    expect(events).toContainEqual({ kind: "hiddenRemoved", battlefield: BF, owner: "p1", trashId });
    // Both happened in the first Cleanup; the second (cleanupChanged) changed nothing.
    const kinds = events.map((event) => event.kind);
    expect(kinds.indexOf("hiddenRemoved")).toBeLessThan(kinds.lastIndexOf("cleanup"));
    assertConservation(state);
  });
});

/* ---------------------------------------------------------------- */
/*  Facedown Zone (107.3)                                           */
/* ---------------------------------------------------------------- */

describe("Facedown Zone (107.3.b, 107.3.c)", () => {
  it("sends a Hidden card to its owner's trash when its controller differs from the owner", () => {
    // p2's card hidden by p1 (who controls it and the battlefield), then p1 loses control.
    const state0 = edit(controlledBy("p1"), (draft) => hide(draft, id("c7"), "p1"));
    const { state, events } = runOn(state0, (draft) => markCleanup(draft, "boardChange"));
    expect(state.battlefields[0]!.facedown).toBeNull();
    expect(state.players.p2.trash).toHaveLength(1);
    expect(state.players.p1.trash).toHaveLength(0);
    expect(events).toContainEqual({
      kind: "hiddenRemoved",
      battlefield: BF,
      owner: "p2",
      trashId: state.players.p2.trash[0]!,
    });
  });

  it("trashes a Hidden card whose controller changed while the battlefield stayed controlled (323.6.a)", () => {
    let hidden: CardInstanceId | undefined;
    const state0 = edit(controlledBy("p1"), (draft) => {
      placeUnit(draft, P1_UNIT, AT_BF);
      hidden = hide(draft, P1_HAND, "p1");
      draft.cards[hidden]!.controller = "p2";
    });
    const { state } = runOn(state0, () => {});
    expect(state.battlefields[0]!.controller).toBe("p1");
    expect(state.battlefields[0]!.facedown).toBeNull();
    expect(state.players.p1.trash).toHaveLength(1);
  });

  it("keeps a Hidden card while its controller controls the battlefield", () => {
    const state0 = edit(controlledBy("p1"), (draft) => {
      placeUnit(draft, P1_UNIT, AT_BF);
      hide(draft, P1_HAND, "p1");
    });
    const { state } = runOn(state0, () => {});
    expect(state.battlefields[0]!.facedown).not.toBeNull();
  });

  it("rejects a second card", () => {
    const state = addToHand(controlledBy("p1"), "extra", "unit", "p1");
    expect(() =>
      edit(state, (draft) => {
        hide(draft, P1_HAND, "p1");
        hide(draft, id("extra"), "p1");
      }),
    ).toThrow(ConservationError);
  });

  it("rejects a card whose controller does not control the battlefield", () => {
    expect(() => edit(makeState(), (draft) => hide(draft, P1_HAND, "p1"))).toThrow(
      ConservationError,
    );
    const p2Card = id("c7");
    expect(() => edit(controlledBy("p1"), (draft) => hide(draft, p2Card, "p2"))).toThrow(
      ConservationError,
    );
  });

  it("is not a location: a facedown card has none", () => {
    let hidden: CardInstanceId | undefined;
    const state = edit(controlledBy("p1"), (draft) => {
      hidden = hide(draft, P1_HAND, "p1");
    });
    expect(locationOf(state, hidden!)).toBeNull();
  });
});

/* ---------------------------------------------------------------- */
/*  Cleanup step 5: recall (323.6, 459.1)                           */
/* ---------------------------------------------------------------- */

describe("Cleanup step 5: recall (323.6, 459.1)", () => {
  /** p1's gear, already on the board in p1's base. */
  function withGear(state: GameState = makeState()): GameState {
    return edit(state, (draft) => {
      const gear = id("g1");
      draft.cards[gear] = {
        id: gear,
        defId: "gear",
        owner: "p1",
        controller: "p1",
        exhausted: true,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      draft.players.p1.base.push(gear);
    });
  }

  it("recalls unattached gear at a battlefield to its controller's base, keeping it the same object", () => {
    const state0 = edit(withGear(), (draft) => {
      moveCard(draft, id("g1"), { zone: "battlefield", battlefield: 0, slot: "gear" });
      markCleanup(draft, "moveCompleted");
    });
    expect(state0.battlefields[0]!.gear).toEqual([id("g1")]);
    expect(locationOf(state0, id("g1"))).toEqual(AT_BF);
    const { state, events } = runOn(state0, () => {});
    expect(state.battlefields[0]!.gear).toEqual([]);
    expect(state.players.p1.base).toContain(id("g1"));
    // 460.1: a recall is not a move and keeps statuses.
    expect(state.cards[id("g1")]!.exhausted).toBe(true);
    expect(events).toContainEqual({ kind: "recalled", card: id("g1"), seat: "p1" });
    assertConservation(state);
  });

  it("recalls gear to its controller's base, not its owner's", () => {
    const state0 = edit(withGear(), (draft) => {
      moveCard(draft, id("g1"), { zone: "battlefield", battlefield: 0, slot: "gear" });
      draft.cards[id("g1")]!.controller = "p2";
      markCleanup(draft, "moveCompleted");
    });
    const { state } = runOn(state0, () => {});
    expect(state.players.p2.base).toContain(id("g1"));
    expect(state.players.p1.base).not.toContain(id("g1"));
  });

  it("recalls a permanent in a base other than its controller's", () => {
    const state0 = edit(makeState(), (draft) => {
      draft.cards[P2_UNIT]!.controller = "p1";
      markCleanup(draft, "statusChange");
    });
    const { state, events } = runOn(state0, () => {});
    expect(state.players.p2.base).toEqual([]);
    expect(state.players.p1.base).toEqual([P1_UNIT, P2_UNIT]);
    expect(events).toContainEqual({ kind: "recalled", card: P2_UNIT, seat: "p1" });
  });

  it("does not recall units at a battlefield", () => {
    const state0 = edit(makeState(), (draft) => placeUnit(draft, P1_UNIT, AT_BF));
    const { state } = runOn(state0, () => {});
    expect(state.battlefields[0]!.units).toEqual([P1_UNIT]);
  });
});

/* ---------------------------------------------------------------- */
/*  Cleanup step 8: Contested (323.10, 190.3.b.1)                   */
/* ---------------------------------------------------------------- */

describe("Cleanup step 8: Contested (323.10, 323.10.a)", () => {
  it("removes p1's Contested when p1 has no units there", () => {
    const state0 = edit(makeState(), (draft) => {
      placeUnit(draft, P1_UNIT, AT_BF);
      // p1's unit leaves again before the Cleanup.
      placeUnit(draft, P1_UNIT, { kind: "base", seat: "p1" });
    });
    expect(state0.battlefields[0]!.contestedBy).toBe("p1");
    const { state } = runOn(state0, () => {});
    expect(state.battlefields[0]!.contestedBy).toBeNull();
  });

  it("keeps p1's Contested while p1 has a unit there", () => {
    const state0 = edit(makeState(), (draft) => {
      placeUnit(draft, P1_UNIT, AT_BF);
      placeUnit(draft, P2_UNIT, AT_BF);
    });
    const { state } = runOn(state0, () => {});
    expect(state.battlefields[0]!.contestedBy).toBe("p1");
  });

  it("reapplies Contested for p2 when p2's unit is at a battlefield p2 does not control", () => {
    const state0 = edit(makeState(), (draft) => {
      placeUnit(draft, P1_UNIT, AT_BF);
      placeUnit(draft, P2_UNIT, AT_BF);
      placeUnit(draft, P1_UNIT, { kind: "base", seat: "p1" });
    });
    expect(state0.battlefields[0]!.contestedBy).toBe("p1");
    const { state } = runOn(state0, () => {});
    expect(state.battlefields[0]!.contestedBy).toBe("p2");
  });

  it("does not reapply Contested for units whose controller controls the battlefield", () => {
    const state0 = edit(controlledBy("p2"), (draft) => {
      placeUnit(draft, P1_UNIT, AT_BF);
      placeUnit(draft, P2_UNIT, AT_BF);
      placeUnit(draft, P1_UNIT, { kind: "base", seat: "p1" });
    });
    const { state } = runOn(state0, () => {});
    expect(state.battlefields[0]!.controller).toBe("p2");
    expect(state.battlefields[0]!.contestedBy).toBeNull();
  });

  it("stabilizes: a Cleanup after the reapplication changes nothing", () => {
    const state0 = edit(makeState(), (draft) => {
      placeUnit(draft, P1_UNIT, AT_BF);
      placeUnit(draft, P2_UNIT, AT_BF);
      placeUnit(draft, P1_UNIT, { kind: "base", seat: "p1" });
    });
    const { state, events } = runOn(state0, () => {});
    // 1: reapplies Contested for p2; 2: Stages and starts p2's Showdown
    // (323.7, 323.11); 3: changes nothing.
    expect(events.filter((event) => event.kind === "cleanup")).toHaveLength(3);
    expect(state.showdown?.focus).toBe("p2");
    expect(state.pendingTasks).toEqual([]);
  });
});
