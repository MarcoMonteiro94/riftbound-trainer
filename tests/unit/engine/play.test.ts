import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  IllegalIntentError,
  locateCard,
  timingAllows,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  unit2: {
    id: "unit2",
    name: "Two Cost Unit",
    type: "unit",
    domains: ["fury"],
    energyCost: 2,
    powerCost: [],
    might: 2,
    tags: [],
  },
  unitR: {
    id: "unitR",
    name: "One Fury Unit",
    type: "unit",
    domains: ["fury"],
    energyCost: 1,
    powerCost: ["fury"],
    might: 2,
    tags: [],
  },
  gear: {
    id: "gear",
    name: "Test Gear",
    type: "gear",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
  },
  spell: {
    id: "spell",
    name: "Plain Spell",
    type: "spell",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
  },
  actionSpell: {
    id: "actionSpell",
    name: "Action Spell",
    type: "spell",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    timing: "action",
    tags: [],
  },
  reactionSpell: {
    id: "reactionSpell",
    name: "Reaction Spell",
    type: "spell",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    timing: "reaction",
    tags: [],
  },
  champion: {
    id: "champion",
    name: "Chosen Champion",
    type: "unit",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    might: 4,
    tags: ["champion"],
  },
};

type Zone = "hand" | "base" | "mainDeck" | "trash" | "championZone";

/** Add cards (with fresh ids) to the state, returning their ids in order. */
function withCards(
  state: GameState,
  cards: readonly { defId: string; seat: Seat; zone: Zone; exhausted?: boolean }[],
): { state: GameState; ids: CardInstanceId[] } {
  const ids: CardInstanceId[] = [];
  const next = produce(state, (draft: Draft<GameState>) => {
    for (const c of cards) {
      const id = cardInstanceId(`c${draft.nextInstance}`);
      draft.nextInstance += 1;
      draft.cards[id] = {
        id,
        defId: c.defId,
        owner: c.seat,
        controller: c.seat,
        exhausted: c.exhausted ?? false,
        damage: 0,
        damageBy: {},
        lastDamage: null,
      };
      draft.players[c.seat][c.zone].push(id);
      ids.push(id);
    }
  });
  return { state: next, ids };
}

function play(state: GameState, intent: Omit<IntentInput & { type: "playCard" }, "type">) {
  return applyIntent(state, { type: "playCard", ...intent }, DEFS);
}

function rejectionCode(state: GameState, intent: IntentInput): IllegalIntentCode | undefined {
  try {
    applyIntent(state, intent, DEFS);
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  return undefined;
}

const exhaust = (runeId: string) => ({ runeId, ability: "exhaust" as const });
const recycle = (runeId: string) => ({ runeId, ability: "recycle" as const });

const pass = (state: GameState, seat: Seat) =>
  applyIntent(state, { type: "passPriority", seat }, DEFS).state;

/** The card of a defId in a zone of `seat`, or undefined. */
function findIn(state: GameState, seat: Seat, zone: Zone, defId: string) {
  return state.players[seat][zone].find((id) => state.cards[id]!.defId === defId);
}

const bfId = (state: GameState) => state.battlefields[0]!.card;

function controlBattlefield(state: GameState, seat: Seat | null): GameState {
  return produce(state, (draft) => {
    draft.battlefields[0]!.controller = seat;
  });
}

/** p1 with a unit of `defId` in hand and two ready Fury runes in base. */
function setupP1(defId = "unit2") {
  const { state, ids } = withCards(makeState(), [
    { defId, seat: "p1", zone: "hand" },
    { defId: "rune", seat: "p1", zone: "base" },
    { defId: "rune", seat: "p1", zone: "base" },
  ]);
  const [card, r1, r2] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];
  return { state, card, r1, r2 };
}

describe("playCard: units (354–359)", () => {
  it("plays a {2} unit paid by exhausting two runes into its Base, exhausted", () => {
    const { state, card, r1, r2 } = setupP1();
    const { state: next } = play(state, {
      seat: "p1",
      cardId: card,
      location: { kind: "base" },
      payWith: [exhaust(r1), exhaust(r2)],
    });
    const unit = findIn(next, "p1", "base", "unit2");
    expect(unit).toBeDefined();
    expect(unit).not.toBe(card); // a new object on the board (124)
    expect(next.cards[unit!]!.exhausted).toBe(true);
    expect(next.cards[unit!]!.controller).toBe("p1");
    expect(next.players.p1.hand).not.toContain(card);
    expect(next.cards[r1]!.exhausted).toBe(true);
    expect(next.cards[r2]!.exhausted).toBe(true);
    expect(next.runePools.p1.energy).toBe(0);
    expect(next.chain.items).toEqual([]);
    expect(next.chain.priority).toBe("p1");
    expect(next.pendingTasks).toEqual([]);
  });

  it("defaults the Location of a unit to its controller's Base", () => {
    const { state, card, r1, r2 } = setupP1();
    const { state: next } = play(state, {
      seat: "p1",
      cardId: card,
      payWith: [exhaust(r1), exhaust(r2)],
    });
    expect(findIn(next, "p1", "base", "unit2")).toBeDefined();
  });

  it("plays a unit to a battlefield p1 controls, without Contested, and keeps control after Cleanup", () => {
    const setup = setupP1();
    const state = controlBattlefield(setup.state, "p1");
    const { state: next, events } = play(state, {
      seat: "p1",
      cardId: setup.card,
      location: { kind: "battlefield", id: bfId(state) },
      payWith: [exhaust(setup.r1), exhaust(setup.r2)],
    });
    const bf = next.battlefields[0]!;
    expect(bf.units).toHaveLength(1);
    expect(next.cards[bf.units[0]!]!.defId).toBe("unit2");
    expect(next.cards[bf.units[0]!]!.exhausted).toBe(true);
    expect(bf.contestedBy).toBeNull();
    expect(bf.controller).toBe("p1");
    expect(events.some((e) => e.kind === "cleanup")).toBe(true);
    expect(events.some((e) => e.kind === "battlefieldControlLost")).toBe(false);
    expect(next.pendingTasks).toEqual([]);
  });

  it("rejects a battlefield p1 does not control, and nothing changes (runes stay ready)", () => {
    for (const controller of [null, "p2"] as const) {
      const setup = setupP1();
      const state = controlBattlefield(setup.state, controller);
      const intent: IntentInput = {
        type: "playCard",
        seat: "p1",
        cardId: setup.card,
        location: { kind: "battlefield", id: bfId(state) },
        payWith: [exhaust(setup.r1), exhaust(setup.r2)],
      };
      const before = structuredClone(state);
      expect(rejectionCode(state, intent)).toBe("invalid_location");
      expect(state).toEqual(before);
      // The same state still plays the unit to the Base: nothing was spent.
      const ok = applyIntent(state, { ...intent, location: { kind: "base" } }, DEFS).state;
      expect(findIn(ok, "p1", "base", "unit2")).toBeDefined();
      expect(state.cards[setup.r1]!.exhausted).toBe(false);
      expect(state.cards[setup.r2]!.exhausted).toBe(false);
      expect(state.players.p1.hand).toContain(setup.card);
    }
  });

  it("rejects the opponent's Base and an unknown battlefield as Locations", () => {
    const { state, card, r1, r2 } = setupP1();
    const payWith = [exhaust(r1), exhaust(r2)];
    expect(
      rejectionCode(state, {
        type: "playCard",
        seat: "p1",
        cardId: card,
        location: { kind: "base", seat: "p2" },
        payWith,
      }),
    ).toBe("invalid_location");
    expect(
      rejectionCode(state, {
        type: "playCard",
        seat: "p1",
        cardId: card,
        location: { kind: "battlefield", id: "nope" },
        payWith,
      }),
    ).toBe("invalid_location");
  });
});

describe("playCard: costs (356–357)", () => {
  it("rejects {1, [R]} with no Fury Power available, undoing the rune activations", () => {
    const { state, card, r1, r2 } = setupP1("unitR");
    const intent: IntentInput = {
      type: "playCard",
      seat: "p1",
      cardId: card,
      payWith: [exhaust(r1), exhaust(r2)],
    };
    const before = structuredClone(state);
    expect(rejectionCode(state, intent)).toBe("cannot_pay_cost");
    expect(state).toEqual(before);
    expect(state.cards[r1]!.exhausted).toBe(false);
    expect(state.runePools.p1.energy).toBe(0);
  });

  it("pays {1, [R]} by exhausting one rune and recycling a Fury rune to the bottom of the Rune Deck", () => {
    const { state, card, r1, r2 } = setupP1("unitR");
    const { state: next } = play(state, {
      seat: "p1",
      cardId: card,
      payWith: [exhaust(r1), recycle(r2)],
    });
    expect(findIn(next, "p1", "base", "unitR")).toBeDefined();
    expect(next.cards[r2]).toBeUndefined(); // a new object in the Rune Deck (124)
    const deck = next.players.p1.runeDeck;
    expect(deck).toHaveLength(state.players.p1.runeDeck.length + 1);
    expect(next.cards[deck.at(-1)!]!.defId).toBe("rune");
    expect(deck.slice(0, -1)).toEqual(state.players.p1.runeDeck);
    expect(next.runePools.p1).toEqual(state.runePools.p1);
  });

  it("rejects when payWith does not cover the cost at all", () => {
    const { state, card, r1 } = setupP1();
    expect(
      rejectionCode(state, { type: "playCard", seat: "p1", cardId: card, payWith: [exhaust(r1)] }),
    ).toBe("cannot_pay_cost");
    expect(rejectionCode(state, { type: "playCard", seat: "p1", cardId: card })).toBe(
      "cannot_pay_cost",
    );
  });

  it("pays from what is already in the pool and leaves the surplus there (166.3)", () => {
    const { state: s0, card, r1, r2 } = setupP1();
    const state = produce(s0, (draft) => {
      draft.runePools.p1.energy = 1;
    });
    const { state: next } = play(state, {
      seat: "p1",
      cardId: card,
      payWith: [exhaust(r1), exhaust(r2)],
    });
    expect(next.runePools.p1.energy).toBe(1);
  });

  it("rejects a payWith rune that is exhausted, not p1's or listed twice, undoing everything", () => {
    const { state: s0, card, r1 } = setupP1();
    const { state, ids } = withCards(s0, [
      { defId: "rune", seat: "p1", zone: "base", exhausted: true },
      { defId: "rune", seat: "p2", zone: "base" },
    ]);
    const [tired, theirs] = ids as [CardInstanceId, CardInstanceId];
    const tryPay = (payWith: { runeId: string; ability: "exhaust" | "recycle" }[]) =>
      rejectionCode(state, { type: "playCard", seat: "p1", cardId: card, payWith });
    expect(tryPay([exhaust(r1), exhaust(tired)])).toBe("card_exhausted");
    expect(tryPay([exhaust(r1), exhaust(theirs)])).toBe("not_controller");
    expect(tryPay([exhaust(r1), exhaust(r1)])).toBe("card_exhausted");
    expect(tryPay([exhaust(r1), exhaust("c5")])).toBe("invalid_target");
  });
});

describe("playCard: gear (359.2.d)", () => {
  it("puts a gear into its controller's Base, ready", () => {
    const { state, ids } = withCards(makeState(), [{ defId: "gear", seat: "p1", zone: "hand" }]);
    const { state: next } = play(state, { seat: "p1", cardId: ids[0]! });
    const gear = findIn(next, "p1", "base", "gear");
    expect(gear).toBeDefined();
    expect(next.cards[gear!]!.exhausted).toBe(false);
    expect(next.chain.items).toEqual([]);
    expect(next.chain.priority).toBe("p1");
  });

  it("rejects a Location for a gear", () => {
    const { state, ids } = withCards(makeState(), [{ defId: "gear", seat: "p1", zone: "hand" }]);
    const intent: IntentInput = {
      type: "playCard",
      seat: "p1",
      cardId: ids[0]!,
      location: { kind: "battlefield", id: bfId(state) },
    };
    expect(rejectionCode(controlBattlefield(state, "p1"), intent)).toBe("invalid_location");
  });
});

describe("playCard: spells (359.3, 340)", () => {
  it("leaves a plain spell Finalized on the chain until both pass, then trashes it", () => {
    const { state, ids } = withCards(makeState(), [{ defId: "spell", seat: "p1", zone: "hand" }]);
    const afterPlay = play(state, { seat: "p1", cardId: ids[0]! }).state;
    expect(afterPlay.chain.items).toHaveLength(1);
    const item = afterPlay.chain.items[0]!;
    expect(item.status).toBe("finalized");
    expect(item.controller).toBe("p1");
    expect(locateCard(afterPlay, item.sourceId!)).toEqual({ zone: "chain" });
    expect(afterPlay.chain.priority).toBe("p1");

    const afterP1 = pass(afterPlay, "p1");
    expect(afterP1.chain.items).toHaveLength(1);
    expect(afterP1.chain.priority).toBe("p2");

    const resolved = pass(afterP1, "p2");
    expect(resolved.chain.items).toEqual([]);
    const trashed = findIn(resolved, "p1", "trash", "spell");
    expect(trashed).toBeDefined();
    expect(trashed).not.toBe(item.sourceId); // a new object (124)
    expect(resolved.chain.priority).toBe("p1");
    expect(resolved.pendingTasks).toEqual([]);
  });

  it("lets p2 answer p1's spell with a Reaction spell, which resolves first", () => {
    const { state, ids } = withCards(makeState(), [
      { defId: "spell", seat: "p1", zone: "hand" },
      { defId: "reactionSpell", seat: "p2", zone: "hand" },
    ]);
    let s = play(state, { seat: "p1", cardId: ids[0]! }).state;
    s = pass(s, "p1");
    expect(s.chain.priority).toBe("p2");
    s = play(s, { seat: "p2", cardId: ids[1]! }).state;
    expect(s.chain.items.map((i) => i.controller)).toEqual(["p1", "p2"]);
    expect(s.chain.priority).toBe("p2");

    s = pass(pass(s, "p2"), "p1");
    expect(s.chain.items).toHaveLength(1);
    expect(findIn(s, "p2", "trash", "reactionSpell")).toBeDefined();
    expect(findIn(s, "p1", "trash", "spell")).toBeUndefined();
    expect(s.chain.priority).toBe("p1");

    s = pass(pass(s, "p1"), "p2");
    expect(s.chain.items).toEqual([]);
    expect(findIn(s, "p1", "trash", "spell")).toBeDefined();
  });

  it("rejects p2's plain or Action spell on p1's chain by timing", () => {
    const { state, ids } = withCards(makeState(), [
      { defId: "spell", seat: "p1", zone: "hand" },
      { defId: "spell", seat: "p2", zone: "hand" },
      { defId: "actionSpell", seat: "p2", zone: "hand" },
    ]);
    const s = pass(play(state, { seat: "p1", cardId: ids[0]! }).state, "p1");
    expect(s.chain.priority).toBe("p2");
    expect(rejectionCode(s, { type: "playCard", seat: "p2", cardId: ids[1]! })).toBe(
      "invalid_timing",
    );
    expect(rejectionCode(s, { type: "playCard", seat: "p2", cardId: ids[2]! })).toBe(
      "invalid_timing",
    );
  });

  it("rejects a Reaction spell from a player without Priority", () => {
    const { state, ids } = withCards(makeState(), [
      { defId: "spell", seat: "p1", zone: "hand" },
      { defId: "reactionSpell", seat: "p2", zone: "hand" },
    ]);
    const s = play(state, { seat: "p1", cardId: ids[0]! }).state;
    expect(s.chain.priority).toBe("p1");
    expect(rejectionCode(s, { type: "playCard", seat: "p2", cardId: ids[1]! })).toBe("no_priority");
  });
});

describe("playCard: timing (152–155, 159.2, 310.1.a)", () => {
  it("rejects a plain card outside the Main Phase, on the opponent's turn or with a chain", () => {
    const { state, ids } = withCards(makeState(), [
      { defId: "gear", seat: "p1", zone: "hand" },
      { defId: "gear", seat: "p2", zone: "hand" },
      { defId: "spell", seat: "p1", zone: "hand" },
    ]);
    const [gear1, gear2, spell] = ids as [CardInstanceId, CardInstanceId, CardInstanceId];

    const notMain = produce(state, (draft) => {
      draft.turn.phase = "draw";
    });
    expect(rejectionCode(notMain, { type: "playCard", seat: "p1", cardId: gear1 })).toBe(
      "invalid_timing",
    );

    // p2 holds Priority on p1's turn (forged), but it is still not p2's turn.
    const p2Priority = produce(state, (draft) => {
      draft.chain.priority = "p2";
    });
    expect(rejectionCode(p2Priority, { type: "playCard", seat: "p2", cardId: gear2 })).toBe(
      "invalid_timing",
    );

    const withChain = play(state, { seat: "p1", cardId: spell }).state;
    expect(withChain.chain.priority).toBe("p1");
    expect(rejectionCode(withChain, { type: "playCard", seat: "p1", cardId: gear1 })).toBe(
      "invalid_timing",
    );
  });

  it("lets a Reaction card be played on the opponent's turn with Priority and an empty chain", () => {
    const { state, ids } = withCards(makeState(), [
      { defId: "reactionSpell", seat: "p2", zone: "hand" },
    ]);
    // An Open state on p1's turn where p2 holds Priority (forged: unreachable in Phase 1).
    const forged = produce(state, (draft) => {
      draft.chain.priority = "p2";
    });
    const s = play(forged, { seat: "p2", cardId: ids[0]! }).state;
    expect(s.chain.items).toHaveLength(1);
    expect(s.chain.priority).toBe("p2");
  });

  it("timingAllows follows the keyword table, including a forged Showdown", () => {
    const at = (
      showdown: boolean,
      open: boolean,
      extra: Partial<{ ownTurn: boolean; main: boolean }> = {},
    ) => ({ showdown, open, ownTurn: extra.ownTurn ?? true, main: extra.main ?? true });

    // No keyword: Neutral Open, own turn, Main only.
    expect(timingAllows(undefined, at(false, true))).toBe(true);
    expect(timingAllows(undefined, at(false, false))).toBe(false);
    expect(timingAllows(undefined, at(true, true))).toBe(false);
    expect(timingAllows(undefined, at(false, true, { ownTurn: false }))).toBe(false);
    expect(timingAllows(undefined, at(false, true, { main: false }))).toBe(false);

    // Action: also Showdown Open, never Closed.
    expect(timingAllows("action", at(false, true))).toBe(true);
    expect(timingAllows("action", at(true, true))).toBe(true);
    expect(timingAllows("action", at(true, true, { ownTurn: false }))).toBe(true);
    expect(timingAllows("action", at(false, false))).toBe(false);
    expect(timingAllows("action", at(true, false))).toBe(false);

    // Reaction: also any Closed state, on either turn.
    expect(timingAllows("reaction", at(false, true))).toBe(true);
    expect(timingAllows("reaction", at(true, true))).toBe(true);
    expect(timingAllows("reaction", at(false, false))).toBe(true);
    expect(timingAllows("reaction", at(true, false, { ownTurn: false }))).toBe(true);
  });
});

describe("playCard: where the card comes from (108.3.d)", () => {
  it("plays the Chosen Champion from the Champion Zone", () => {
    const { state, ids } = withCards(makeState(), [
      { defId: "champion", seat: "p1", zone: "championZone" },
    ]);
    const { state: next } = play(state, { seat: "p1", cardId: ids[0]! });
    expect(next.players.p1.championZone).toEqual([]);
    expect(findIn(next, "p1", "base", "champion")).toBeDefined();
  });

  it("rejects cards in the Main Deck, the Trash, the opponent's hand or unknown", () => {
    const { state, ids } = withCards(makeState(), [
      { defId: "gear", seat: "p1", zone: "mainDeck" },
      { defId: "gear", seat: "p1", zone: "trash" },
      { defId: "gear", seat: "p2", zone: "hand" },
    ]);
    for (const id of ids) {
      expect(rejectionCode(state, { type: "playCard", seat: "p1", cardId: id })).toBe(
        "invalid_target",
      );
    }
    expect(rejectionCode(state, { type: "playCard", seat: "p1", cardId: "zzz" })).toBe(
      "card_not_found",
    );
  });

  it("rejects a rune from hand: only units, gear and spells are played", () => {
    const { state, ids } = withCards(makeState(), [{ defId: "rune", seat: "p1", zone: "hand" }]);
    expect(rejectionCode(state, { type: "playCard", seat: "p1", cardId: ids[0]! })).toBe(
      "invalid_target",
    );
  });
});
