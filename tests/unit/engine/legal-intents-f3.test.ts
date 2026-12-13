/**
 * `legalIntents` for the F3 intents (#71): `decide`, `activateAbility`, `hide`
 * and `playCard` from the Facedown Zone. Every intent offered is accepted by
 * `applyIntent` on the same state (`offered`).
 */

import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  decisionId,
  engineRules,
  legalIntents,
  MAX_DECISION_CANDIDATES,
  moveCard,
  type Ability,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type EngineRules,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DEFAULT_RULES } from "@/lib/sim/engine/rules";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "./fixtures/build-state";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

const draw1 = { kind: "draw", amount: 1 } as const;

function gear(id: string, abilities: readonly Ability[], extra: Partial<CardDefinition> = {}) {
  return {
    id,
    name: id,
    type: "gear",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
    abilities,
    ...extra,
  } satisfies CardDefinition;
}

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  ...DECK_DEFS,
  // "[1], [E]: Draw 1."
  drawGear: gear("drawGear", [
    { id: "draw", kind: "activated", cost: { energy: 1, exhaustSelf: true }, effect: draw1 },
  ]),
  // "[1] or [C]: Draw 1."
  choiceGear: gear("choiceGear", [
    {
      id: "draw",
      kind: "activated",
      cost: { energy: 1 },
      alternativeCosts: [{ power: ["C"] }],
      effect: draw1,
    },
  ]),
  // "[E]: Draw 1. Use this ability only once each turn."
  onceGear: gear("onceGear", [
    {
      id: "draw",
      kind: "activated",
      cost: {},
      limit: { per: "turn", times: 1 },
      effect: draw1,
    },
  ]),
  // "[Reaction][>] [E]: Draw 1."
  reactionGear: gear("reactionGear", [
    {
      id: "draw",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: draw1,
    },
  ]),
  // "[E]: Add [1]."
  addGear: gear("addGear", [
    {
      id: "add",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: { kind: "add", energy: 1 },
    },
  ]),
  // "Draw 1." working from the trash only (366.1).
  trashGear: gear("trashGear", [
    { id: "draw", kind: "activated", zone: "trash", cost: {}, effect: draw1 },
  ]),
  // "Equip [1]" (#65).
  equipment: gear("equipment", [], {
    tags: ["Equipment"],
    keywords: [{ id: "equip", value: { energy: 1 } }],
  }),
  // A [0] spell p2 plays to close the state.
  closer: {
    id: "closer",
    name: "Closer",
    type: "spell",
    domains: ["fury"],
    energyCost: 0,
    powerCost: [],
    tags: [],
  },
  // Hidden [1] unit.
  sneak: {
    id: "sneak",
    name: "Sneak",
    type: "unit",
    might: 2,
    energyCost: 1,
    powerCost: [],
    keywords: [{ id: "hidden" }],
    domains: ["fury"],
    tags: [],
  },
};

const id = cardInstanceId;

const abilityIntents = (intents: readonly IntentInput[]) =>
  intents.filter((intent) => intent.type === "activateAbility");

/** Every intent offered is accepted on this very state; returns them. */
function offered(state: GameState, seat: Seat, rules: EngineRules = DEFAULT_RULES): IntentInput[] {
  const intents = legalIntents(state, seat, DEFS, rules);
  for (const intent of intents) {
    expect(() => applyIntent(state, intent, DEFS, rules), JSON.stringify(intent)).not.toThrow();
  }
  return intents;
}

function addCard(draft: Draft<GameState>, cardId: CardInstanceId, defId: string, seat: Seat) {
  draft.cards[cardId] = {
    id: cardId,
    defId,
    owner: seat,
    controller: seat,
    exhausted: false,
    damage: 0,
    damageBy: {},
    lastDamage: null,
  };
}

/** `makeState` with `defId` as a new card of `seat` in `zone` (a ready rune in p1's Base). */
function withCard(
  defId: string,
  zone: "base" | "hand" | "trash",
  seat: Seat = "p1",
  state: GameState = makeState(),
): { state: GameState; cardId: CardInstanceId } {
  const cardId = id(`x${state.nextInstance}`);
  const next = produce(state, (draft) => {
    addCard(draft, cardId, defId, seat);
    draft.nextInstance += 1;
    draft.players[seat][zone].push(cardId);
    // A ready rune in the Base: the Energy for [1].
    if (!draft.players.p1.base.includes(id("c4"))) {
      draft.players.p1.runeDeck = draft.players.p1.runeDeck.filter((rune) => rune !== id("c4"));
      draft.players.p1.base.push(id("c4"));
    }
  });
  return { state: next, cardId };
}

/* ---------------------------------------------------------------- */
/*  decide                                                          */
/* ---------------------------------------------------------------- */

describe("legalIntents with a pending decision (#71)", () => {
  /** p1 plays a-may-draw and both pass: "you may draw 1" asks p1 a yesNo. */
  function yesNoPending(): GameState {
    const start = buildState({ p1: { hand: ["a-may-draw"], mainDeck: ["a-unit-1", "a-unit-2"] } });
    const cardId = start.players.p1.hand[0]!;
    let state = applyIntent(start, { type: "playCard", seat: "p1", cardId }, DEFS).state;
    state = applyIntent(state, { type: "passPriority", seat: "p1" }, DEFS).state;
    state = applyIntent(state, { type: "passPriority", seat: "p2" }, DEFS).state;
    return state;
  }

  it("a pending yesNo gives the deciding seat exactly decide(true), decide(false), concede", () => {
    const state = yesNoPending();
    const decision = state.pendingDecision!;
    expect(decision).toMatchObject({ kind: "yesNo", seat: "p1" });
    expect(offered(state, "p1")).toEqual([
      { type: "decide", seat: "p1", decisionId: decision.id, answer: true },
      { type: "decide", seat: "p1", decisionId: decision.id, answer: false },
      { type: "concede", seat: "p1" },
    ]);
  });

  it("a pending yesNo gives the other seat only concede", () => {
    expect(offered(yesNoPending(), "p2")).toEqual([{ type: "concede", seat: "p2" }]);
  });

  describe("chooseObjects", () => {
    const rules = engineRules({ decisionContinuations: { noop: () => {} } });
    const pending = (options: string[], min: number, max: number): GameState => {
      const base = buildState();
      return {
        ...base,
        chain: { ...base.chain, priority: null },
        pendingDecision: {
          id: decisionId("dc77"),
          seat: "p1",
          kind: "chooseObjects",
          options,
          params: { min, max },
          resume: { continuation: "noop", frame: null },
        },
      };
    };
    const answers = (state: GameState) =>
      offered(state, "p1", rules).flatMap((intent) =>
        intent.type === "decide" ? [intent.answer] : [],
      );

    it("offers every subset between min and max, smallest first, in option order", () => {
      expect(answers(pending(["a", "b", "c"], 0, 3))).toEqual([
        [],
        ["a"],
        ["b"],
        ["c"],
        ["a", "b"],
        ["a", "c"],
        ["b", "c"],
        ["a", "b", "c"],
      ]);
      expect(answers(pending(["a", "b", "c"], 2, 2))).toEqual([
        ["a", "b"],
        ["a", "c"],
        ["b", "c"],
      ]);
    });

    it("stops at the documented ceiling of MAX_DECISION_CANDIDATES (64) answers", () => {
      expect(MAX_DECISION_CANDIDATES).toBe(64);
      // 8 options have 256 subsets: only the first 64 are offered, and each is legal.
      const options = ["a", "b", "c", "d", "e", "f", "g", "h"];
      expect(answers(pending(options, 0, 8))).toHaveLength(MAX_DECISION_CANDIDATES);
    });
  });
});

/* ---------------------------------------------------------------- */
/*  activateAbility                                                 */
/* ---------------------------------------------------------------- */

describe("legalIntents: activateAbility (377–381)", () => {
  it('offers a ready gear with "[1], [E]: draw 1" in the Main Phase with 1 Energy, and drops it once exhausted', () => {
    const { state, cardId } = withCard("drawGear", "base");
    const intent = abilityIntents(offered(state, "p1"));
    expect(intent).toEqual([
      {
        type: "activateAbility",
        seat: "p1",
        sourceId: cardId,
        abilityId: "draw",
        payWith: [{ runeId: "c4", ability: "exhaust" }],
      },
    ]);

    // Activate it: the gear is exhausted, so it is not offered again, even with Energy to spare.
    let next = applyIntent(state, intent[0]!, DEFS).state;
    next = produce(next, (draft) => {
      draft.runePools.p1.energy = 5;
    });
    expect(next.cards[cardId]!.exhausted).toBe(true);
    expect(abilityIntents(offered(next, "p1"))).toEqual([]);
    // Resolved and ready again: back in the list.
    for (const seat of ["p1", "p2"] as const) {
      next = applyIntent(next, { type: "passPriority", seat }, DEFS).state;
    }
    const ready = produce(next, (draft) => {
      draft.cards[cardId]!.exhausted = false;
    });
    expect(abilityIntents(offered(ready, "p1"))).toHaveLength(1);
  });

  it("does not offer it without the Energy to pay", () => {
    const { state } = withCard("drawGear", "base");
    const broke = produce(state, (draft) => {
      draft.cards[id("c4")]!.exhausted = true;
    });
    expect(abilityIntents(offered(broke, "p1"))).toEqual([]);
    // The pool alone pays: no payWith needed.
    const pooled = produce(broke, (draft) => {
      draft.runePools.p1.energy = 1;
    });
    const [intent] = abilityIntents(offered(pooled, "p1"));
    expect(intent).toMatchObject({ abilityId: "draw" });
    expect(intent).not.toHaveProperty("payWith");
  });

  it("offers nothing to a seat without Priority, nor on the opponent's turn for a Normal ability", () => {
    const { state } = withCard("drawGear", "base");
    expect(abilityIntents(offered(state, "p2"))).toEqual([]);
    const theirTurn = produce(state, (draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p1";
    });
    expect(abilityIntents(offered(theirTurn, "p1"))).toEqual([]);
  });

  it("offers a Reaction ability on the opponent's turn and with a chain, only to who has Priority", () => {
    const { state, cardId } = withCard("reactionGear", "base");
    const closed = produce(state, (draft) => {
      const spell = id("x90");
      addCard(draft, spell, "closer", "p2");
      draft.players.p2.hand.push(spell);
    });
    // p2 plays a spell: p1 gets Priority and may react with the gear.
    const played = applyIntent(
      produce(closed, (draft) => {
        draft.turn.turnPlayer = "p2";
        draft.chain.priority = "p2";
      }),
      { type: "playCard", seat: "p2", cardId: id("x90") },
      DEFS,
    ).state;
    const withChain = applyIntent(played, { type: "passPriority", seat: "p2" }, DEFS).state;
    const intents = legalIntents(withChain, "p1", DEFS);
    expect(abilityIntents(intents)).toMatchObject([{ sourceId: cardId, abilityId: "draw" }]);
    expect(abilityIntents(legalIntents(withChain, "p2", DEFS))).toEqual([]);
  });

  it("offers only the first legal Base Cost for an ability (204.1.b)", () => {
    const { state, cardId } = withCard("choiceGear", "base");
    const intents = abilityIntents(offered(state, "p1"));
    expect(intents).toHaveLength(1);
    expect(intents[0]).toMatchObject({
      sourceId: cardId,
      costChoice: 0,
      payWith: [{ ability: "exhaust" }],
    });

    const exhaustedRune = produce(state, (draft) => {
      draft.cards[id("c4")]!.exhausted = true;
    });
    const fallback = abilityIntents(offered(exhaustedRune, "p1"));
    expect(fallback).toHaveLength(1);
    expect(fallback[0]).toMatchObject({
      sourceId: cardId,
      costChoice: 1,
      payWith: [{ ability: "recycle" }],
    });
  });

  it("drops an ability whose per-turn limit was used", () => {
    const { state, cardId } = withCard("onceGear", "base");
    const intents = abilityIntents(offered(state, "p1"));
    expect(intents).toHaveLength(1);
    const used = applyIntent(state, intents[0]!, DEFS).state;
    const settled = applyIntent(
      applyIntent(used, { type: "passPriority", seat: "p1" }, DEFS).state,
      { type: "passPriority", seat: "p2" },
      DEFS,
    ).state;
    expect(settled.cards[cardId]).toBeDefined();
    expect(abilityIntents(offered(settled, "p1"))).toEqual([]);
  });

  it("offers an Add ability of a gear, which resolves at once", () => {
    const { state, cardId } = withCard("addGear", "base");
    expect(abilityIntents(offered(state, "p1"))).toMatchObject([
      { sourceId: cardId, abilityId: "add" },
    ]);
  });

  it("offers an ability that works off the board only from the zone it names (366.1)", () => {
    const { state: inTrash, cardId } = withCard("trashGear", "trash");
    expect(abilityIntents(offered(inTrash, "p1"))).toMatchObject([
      { sourceId: cardId, abilityId: "draw" },
    ]);
    const { state: inHand } = withCard("trashGear", "hand");
    expect(abilityIntents(offered(inHand, "p1"))).toEqual([]);
  });

  it("offers the Equip of an Equipment on the board (#65), not the one in hand", () => {
    const { state, cardId } = withCard("equipment", "base");
    expect(abilityIntents(offered(state, "p1"))).toMatchObject([
      { sourceId: cardId, abilityId: "kw:equip:0", payWith: [{ ability: "exhaust" }] },
    ]);
    const { state: inHand } = withCard("equipment", "hand");
    expect(abilityIntents(offered(inHand, "p1"))).toEqual([]);
  });

  it("never offers a Basic Rune's Add abilities here: activateRune covers them", () => {
    const { state } = withCard("drawGear", "base");
    expect(
      abilityIntents(offered(state, "p1")).every(
        (intent) => intent.type === "activateAbility" && intent.sourceId !== "c4",
      ),
    ).toBe(true);
    expect(offered(state, "p1").some((intent) => intent.type === "activateRune")).toBe(true);
  });

  it("does not offer a card the seat does not control", () => {
    const { state } = withCard("drawGear", "base", "p2");
    expect(abilityIntents(offered(state, "p1"))).toEqual([]);
  });

  it("keeps the order: hide, activateAbility, activateRune, standardMove, concede", () => {
    const { state } = withCard("drawGear", "base");
    const kinds = offered(state, "p1").map((intent) => intent.type);
    expect(kinds.indexOf("activateAbility")).toBeGreaterThan(kinds.indexOf("endTurn"));
    expect(kinds.indexOf("activateAbility")).toBeLessThan(kinds.indexOf("activateRune"));
    expect(kinds.at(-1)).toBe("concede");
  });
});

/* ---------------------------------------------------------------- */
/*  hide and playCard from the Facedown Zone                        */
/* ---------------------------------------------------------------- */

describe("legalIntents: hide and the Facedown Zone (811, 422)", () => {
  /** p1 controls both battlefields and holds two Hidden units. */
  function hideState(): GameState {
    const base = buildState({
      p1: { hand: ["sneak", "sneak", "a-unit-1"], runes: ["a-rune-fury"] },
    });
    return produce(base, (draft) => {
      for (const bf of draft.battlefields) bf.controller = "p1";
    });
  }
  const hides = (intents: readonly IntentInput[]) =>
    intents.flatMap((intent) => (intent.type === "hide" ? [intent] : []));

  it("offers one hide per Hidden card × battlefield with an empty Facedown Zone", () => {
    const state = hideState();
    const intents = hides(offered(state, "p1"));
    const hidden = state.players.p1.hand.slice(0, 2);
    const bfs = state.battlefields.map((bf) => bf.card);
    expect(intents.map((intent) => [intent.cardId, intent.battlefieldId])).toEqual(
      hidden.flatMap((cardId) => bfs.map((bf) => [cardId, bf])),
    );
    // [A] is paid by recycling a rune (Add [C]).
    expect(intents[0]).toMatchObject({ payWith: [{ ability: "recycle" }] });
  });

  it("skips the battlefield whose Facedown Zone is taken, and the ones it does not control", () => {
    const state = produce(hideState(), (draft) => {
      draft.battlefields[0]!.facedown = draft.players.p1.hand[0]!;
      draft.players.p1.hand.shift();
      draft.battlefields[1]!.controller = "p2";
    });
    // No battlefield is left for the one card still Hidden.
    expect(hides(offered(state, "p1"))).toEqual([]);
  });

  it("offers playCard for the Hidden card in a Facedown Zone, ignoring its base cost (811.1.b)", () => {
    const state = produce(hideState(), (draft) => {
      const cardId = draft.players.p1.hand[0]!;
      draft.cards[cardId]!.seenBy = ["p1"];
      moveCard(draft, cardId, { zone: "facedown", battlefield: 0 });
    });
    const facedown = state.battlefields[0]!.facedown!;
    // The turn after it was hidden (811.1.b).
    const later = produce(state, (draft) => {
      draft.battlefields[0]!.hiddenOnTurn = 0;
    });
    const intents = offered(later, "p1").filter(
      (intent) => intent.type === "playCard" && intent.cardId === facedown,
    );
    expect(intents).toContainEqual({
      type: "playCard",
      seat: "p1",
      cardId: facedown,
      location: { kind: "battlefield", id: state.battlefields[0]!.card },
    });
    expect(intents.every((intent) => intent.type === "playCard" && !intent.payWith)).toBe(true);
  });

  it("does not expose the other seat's Facedown card when it has Priority", () => {
    const state = produce(hideState(), (draft) => {
      const cardId = draft.players.p1.hand[0]!;
      draft.cards[cardId]!.seenBy = ["p1"];
      moveCard(draft, cardId, { zone: "facedown", battlefield: 0 });
      draft.battlefields[0]!.hiddenOnTurn = 0;
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    expect(offered(state, "p2")).toEqual([
      { type: "endTurn", seat: "p2" },
      { type: "concede", seat: "p2" },
    ]);
  });
});
