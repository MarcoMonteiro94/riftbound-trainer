import { produce } from "immer";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_RULES,
  ConservationError,
  InternalEngineError,
  assertConservation,
  addEffect,
  applyIntent,
  evaluateAmount,
  evaluateCondition,
  locationOf,
  matchesFilter,
  moveCard,
  objectsMatching,
  type CardInstanceId,
  type EvalContext,
  type GameState,
} from "@/lib/sim/engine";

import { buildState } from "./fixtures/build-state";
import { DECK_DEFS as DEFS } from "@/lib/sim/client/fixtures/decks";

function ctx(over: Partial<EvalContext> = {}): EvalContext {
  return {
    defs: DEFS,
    rules: DEFAULT_RULES,
    source: null,
    controller: "p1",
    bindings: {},
    ...over,
  };
}

/** The ids of `defId` in a zone list. */
const idsOf = (state: GameState, list: readonly CardInstanceId[], defId: string) =>
  list.filter((id) => state.cards[id]!.defId === defId);

/** Moves board cards of `seat` from its Base to battlefield `bf`, returning their ids. */
function toBattlefield(state: GameState, ids: readonly CardInstanceId[], bf: number): GameState {
  return produce(state, (draft) => {
    for (const id of ids)
      moveCard(draft, id, { zone: "battlefield", battlefield: bf, slot: "units" });
  });
}

/**
 * p1 and p2 each have units in Base; then two of each go to battlefield 0 and
 * one p2 unit to battlefield 1.
 */
function board() {
  let state = buildState({
    p1: { base: ["a-unit-1", "a-unit-2", "a-unit-3"], hand: ["a-unit-5", "a-spell"] },
    p2: { base: ["b-unit-1", "b-unit-3", "b-unit-4"], hand: ["b-unit-1"] },
  });
  const [p1a, p1b, p1c] = state.players.p1.base as CardInstanceId[];
  const [p2a, p2b, p2c] = state.players.p2.base as CardInstanceId[];
  state = toBattlefield(state, [p1a!, p1b!, p2a!, p2b!], 0);
  state = toBattlefield(state, [p2c!], 1);
  return { state, p1: [p1a!, p1b!, p1c!], p2: [p2a!, p2b!, p2c!] };
}

describe("matchesFilter / objectsMatching (355.9.a, 740)", () => {
  it("enemy units here: only the enemy units at the source's battlefield", () => {
    const { state, p1, p2 } = board();
    const source = p1[0]!; // at battlefield 0
    const found = objectsMatching(
      state,
      { type: "unit", controller: "enemy", location: "here" },
      ctx({ source }),
    );
    expect(new Set(found)).toEqual(new Set([p2[0], p2[1]]));
    // Not the friendly ones here, not the enemy one at battlefield 1 nor in hand.
    expect(found).not.toContain(p2[2]);
    expect(found).not.toContain(p1[1]);
  });

  it("friendly units here from a unit in Base: the friendly units of that Base", () => {
    const { state, p1 } = board();
    const found = objectsMatching(
      state,
      { type: "unit", controller: "friendly", location: "here" },
      ctx({ source: p1[2]! }),
    );
    expect(found).toEqual([p1[2]]);
  });

  it("'here' matches nothing when the source is not at a Location", () => {
    const { state } = board();
    const handCard = state.players.p1.hand[0]!;
    expect(objectsMatching(state, { location: "here" }, ctx({ source: handCard }))).toEqual([]);
    expect(objectsMatching(state, { location: "here" }, ctx({ source: null }))).toEqual([]);
  });

  it("'here' from a battlefield's own ability is that battlefield", () => {
    const { state, p2 } = board();
    const bf1 = state.battlefields[1]!.card;
    expect(
      objectsMatching(state, { type: "unit", location: "here" }, ctx({ source: bf1 })),
    ).toEqual([p2[2]]);
  });

  it("a unit refers to the board only (355.9.a.1): hand cards need an explicit zone", () => {
    const { state } = board();
    const [p1Hand5] = state.players.p1.hand;
    expect(matchesFilter(state, p1Hand5!, { type: "unit" }, ctx())).toBe(false);
    expect(matchesFilter(state, p1Hand5!, { type: "unit", zone: "hand" }, ctx())).toBe(true);
    expect(objectsMatching(state, { type: "unit", controller: "friendly" }, ctx())).toHaveLength(3);
  });

  it("location 'battlefield' and 'base'", () => {
    const { state, p1, p2 } = board();
    expect(
      new Set(objectsMatching(state, { type: "unit", location: "battlefield" }, ctx())),
    ).toEqual(new Set([p1[0], p1[1], p2[0], p2[1], p2[2]]));
    expect(objectsMatching(state, { type: "unit", location: "base" }, ctx())).toEqual([p1[2]]);
  });

  it("self, not, anyOf, in, exhausted, cost and tags", () => {
    const { state, p1, p2 } = board();
    const c = ctx({ source: p1[0]!, bindings: { chosen: [p2[0]!, p1[1]!] } });
    expect(objectsMatching(state, { type: "unit", self: true }, c)).toEqual([p1[0]]);
    expect(
      objectsMatching(state, { type: "unit", controller: "friendly", self: false }, c),
    ).toEqual([p1[1], p1[2]]);
    expect(objectsMatching(state, { type: "unit", in: { bound: "chosen" } }, c)).toEqual([
      p1[1],
      p2[0],
    ]);
    expect(
      objectsMatching(state, { type: "unit", not: { controller: "enemy" } }, c).sort(),
    ).toEqual([...p1].sort());
    expect(
      objectsMatching(state, { anyOf: [{ self: true }, { in: { bound: "chosen" } }] }, c).sort(),
    ).toEqual([p1[0]!, p1[1]!, p2[0]!].sort());
    expect(objectsMatching(state, { type: "unit", cost: { op: "gte", value: 3 } }, c)).toEqual([
      p2[1],
      p2[2],
    ]);
    const exhausted = produce(state, (draft) => {
      draft.cards[p2[1]!]!.exhausted = true;
    });
    expect(objectsMatching(exhausted, { type: "unit", exhausted: true }, c)).toEqual([p2[1]]);
    expect(objectsMatching(state, { tags: ["Poro"] }, c)).toEqual([]);
  });

  it("legend and battlefield refer to their own zones; friendly battlefield = controlled", () => {
    const { state } = board();
    const legend = state.players.p1.legendZone[0]!;
    expect(objectsMatching(state, { type: "legend", controller: "friendly" }, ctx())).toEqual([
      legend,
    ]);
    const controlled = produce(state, (draft) => {
      draft.battlefields[1]!.controller = "p1";
    });
    expect(
      objectsMatching(controlled, { type: "battlefield", controller: "friendly" }, ctx()),
    ).toEqual([state.battlefields[1]!.card]);
    // An uncontrolled battlefield is neither friendly nor enemy.
    expect(objectsMatching(state, { type: "battlefield", controller: "enemy" }, ctx())).toEqual([]);
  });

  it("occupied, uncontrolled and open battlefields can be read (170.11)", () => {
    const { state: initial, p2 } = board();
    const state = produce(initial, (draft) => {
      moveCard(draft, p2[2]!, { zone: "base", seat: "p2" });
      draft.battlefields[1]!.controller = "p2";
    });
    // Battlefield 1 now has no units but is controlled; battlefield 0 is occupied.
    const [bf0, bf1] = state.battlefields.map((bf) => bf.card);
    const status = (s: "occupied" | "uncontrolled" | "open") =>
      objectsMatching(state, { battlefieldStatus: s }, ctx());
    expect(status("occupied")).toEqual([bf0]);
    expect(status("uncontrolled")).toEqual([bf0]);
    expect(status("open")).toEqual([]);
    const opened = produce(state, (draft) => {
      draft.battlefields[1]!.controller = null;
    });
    expect(objectsMatching(opened, { battlefieldStatus: "open" }, ctx())).toEqual([bf1]);
  });
});

describe("atEventBattlefield (the battlefield a trigger's event names)", () => {
  it("matches the objects at that battlefield, and nothing without one", () => {
    const { state, p1 } = board();
    const [bf0, bf1] = state.battlefields.map((bf) => bf.card);
    const here = state.battlefields[0]!.units;
    const filter = { type: "unit" as const, atEventBattlefield: true as const };
    expect(objectsMatching(state, filter, ctx())).toEqual([]);
    expect(objectsMatching(state, filter, ctx({ eventBattlefield: bf0 }))).toEqual(here);
    expect(objectsMatching(state, filter, ctx({ eventBattlefield: bf1 }))).toEqual(
      state.battlefields[1]!.units,
    );
    // A unit in a base is at no battlefield.
    expect(state.players.p1.base).toEqual([p1[2]]);
    expect(matchesFilter(state, p1[2]!, filter, ctx({ eventBattlefield: bf0 }))).toBe(false);
  });
});

describe("spells (355.9.a.2)", () => {
  it("{ type: spell } matches only a spell Finalized on the chain", () => {
    const state = buildState({ p1: { hand: ["a-spell", "a-reaction"] } });
    const [spellInHand, reaction] = state.players.p1.hand as CardInstanceId[];
    expect(objectsMatching(state, { type: "spell" }, ctx())).toEqual([]);
    expect(matchesFilter(state, spellInHand!, { type: "spell" }, ctx())).toBe(false);

    // Pending on the chain: put it there by hand, still Pending.
    const pending = produce(state, (draft) => {
      moveCard(
        draft,
        reaction!,
        { zone: "chain", payload: { type: "playSpell" } },
        {
          controller: "p1",
        },
      );
    });
    const pendingItem = pending.chain.items[0]!;
    expect(pendingItem.status).toBe("pending");
    expect(matchesFilter(pending, pendingItem.sourceId!, { type: "spell" }, ctx())).toBe(false);

    // Played for real: FEPR finalizes it and it waits on the chain.
    const played = applyIntent(
      state,
      { type: "playCard", seat: "p1", cardId: reaction! },
      DEFS,
    ).state;
    const item = played.chain.items[0]!;
    expect(item.status).toBe("finalized");
    expect(objectsMatching(played, { type: "spell" }, ctx())).toEqual([item.sourceId]);
    expect(objectsMatching(played, { type: "spell", controller: "enemy" }, ctx())).toEqual([]);
    expect(objectsMatching(played, { type: "spell", zone: "hand" }, ctx())).toEqual([
      played.players.p1.hand[0],
    ]);
  });
});

describe("Mighty (708–711)", () => {
  it("a unit of Might 5 on the board is Mighty; current Might through the layers (710)", () => {
    const state = buildState({ p1: { base: ["a-unit-5", "a-unit-3"] } });
    const [five, three] = state.players.p1.base as CardInstanceId[];
    expect(objectsMatching(state, { mighty: true }, ctx())).toEqual([five]);
    expect(objectsMatching(state, { type: "unit", mighty: false }, ctx())).toEqual([three]);

    const pumped = produce(state, (draft) => {
      addEffect(draft, DEFS, {
        sourceId: three!,
        target: three!,
        op: { kind: "modifyMight", amount: 2 },
        duration: "thisTurn",
      });
      addEffect(draft, DEFS, {
        sourceId: five!,
        target: five!,
        op: { kind: "modifyMight", amount: -1 },
        duration: "thisTurn",
      });
    });
    expect(objectsMatching(pumped, { mighty: true }, ctx())).toEqual([three]);
    expect(objectsMatching(pumped, { might: { op: "eq", value: 4 } }, ctx())).toEqual([five]);
  });

  it("a card in hand is evaluated by its printed Might (711)", () => {
    const state = buildState({ p1: { hand: ["a-unit-5", "a-unit-3"] } });
    const [five, three] = state.players.p1.hand as CardInstanceId[];
    // Effects that would change their Might if it were read through the layers.
    const providers = [
      () =>
        [five!, three!].map((target, i) => ({
          id: `test:${i}`,
          timestamp: i,
          sourceId: target,
          target,
          layer: 4 as const,
          op: { kind: "modifyMight" as const, amount: target === five ? -3 : 3 },
          duration: "permanent" as const,
        })),
    ];
    const c = ctx({ rules: { effectProviders: providers } });
    expect(matchesFilter(state, five!, { zone: "hand", mighty: true }, c)).toBe(true);
    expect(matchesFilter(state, three!, { zone: "hand", mighty: true }, c)).toBe(false);
    expect(matchesFilter(state, five!, { zone: "hand", might: { op: "eq", value: 5 } }, c)).toBe(
      true,
    );
    // Without the zone, "unit" refers to the board (355.9.a.1).
    expect(matchesFilter(state, five!, { mighty: true }, ctx())).toBe(false);
  });

  it("reads the Might for reference: negative counts as 0 (143.2.c)", () => {
    const state = buildState({ p1: { base: ["a-unit-1"] } });
    const [one] = state.players.p1.base as CardInstanceId[];
    const shrunk = produce(state, (draft) => {
      addEffect(draft, DEFS, {
        sourceId: one!,
        target: one!,
        op: { kind: "modifyMight", amount: -3 },
        duration: "thisTurn",
      });
    });
    expect(matchesFilter(shrunk, one!, { might: { op: "eq", value: 0 } }, ctx())).toBe(true);
  });

  it("Might and Mighty never match a non-unit", () => {
    const state = buildState({ p1: { base: ["a-gear"] } });
    const [gear] = state.players.p1.base as CardInstanceId[];
    expect(matchesFilter(state, gear!, { mighty: false }, ctx())).toBe(false);
    expect(matchesFilter(state, gear!, { might: { op: "gte", value: 0 } }, ctx())).toBe(false);
  });
});

describe("evaluateCondition (364.3)", () => {
  it("youPlayedAnotherCardThisTurn: false at the start of the turn, true after another card is Finalized (812.1.c)", () => {
    const state = buildState({
      p1: { hand: ["a-reaction", "a-unit-5"] },
      p2: { hand: ["b-reaction"] },
    });
    const [reaction, legionCard] = state.players.p1.hand as CardInstanceId[];
    const condition = { kind: "youPlayedAnotherCardThisTurn" } as const;
    expect(evaluateCondition(state, condition, ctx({ source: legionCard! }))).toBe(false);

    const played = applyIntent(
      state,
      { type: "playCard", seat: "p1", cardId: reaction! },
      DEFS,
    ).state;
    const onChain = played.chain.items[0]!.sourceId!;
    expect(played.finalizedThisTurn.p1).toEqual([onChain]);
    expect(evaluateCondition(played, condition, ctx({ source: legionCard! }))).toBe(true);
    // The card itself is not "another" card.
    expect(evaluateCondition(played, condition, ctx({ source: onChain }))).toBe(false);
    // The opponent has not played one.
    expect(evaluateCondition(played, condition, ctx({ controller: "p2" }))).toBe(false);
  });

  it("a card follows its new ids: a unit played and on the board is not 'another' card", () => {
    const state = buildState({
      p1: { hand: ["a-unit-1"], runes: ["a-rune-fury"] },
    });
    const [unit] = state.players.p1.hand as CardInstanceId[];
    const [rune] = state.players.p1.base as CardInstanceId[];
    const played = applyIntent(
      state,
      {
        type: "playCard",
        seat: "p1",
        cardId: unit!,
        payWith: [{ runeId: rune!, ability: "exhaust" }],
      },
      DEFS,
    ).state;
    const onBoard = idsOf(played, played.players.p1.base, "a-unit-1")[0]!;
    expect(locationOf(played, onBoard)).toEqual({ kind: "base", seat: "p1" });
    expect(played.finalizedThisTurn.p1).toEqual([onBoard]);
    const condition = { kind: "youPlayedAnotherCardThisTurn" } as const;
    expect(evaluateCondition(played, condition, ctx({ source: onBoard }))).toBe(false);
  });

  it("a card replayed in the same turn is renamed in every entry (812.1.c)", () => {
    const state = buildState({ p1: { base: ["a-unit-1"] } });
    const [unit] = state.players.p1.base as CardInstanceId[];
    // Finalized twice this turn (e.g. played, then played again from a public zone).
    const twice = produce(state, (draft) => {
      draft.finalizedThisTurn.p1.push(unit!, unit!);
      moveCard(draft, unit!, { zone: "trash", seat: "p1" });
    });
    const inTrash = twice.players.p1.trash[0]!;
    expect(twice.finalizedThisTurn.p1).toEqual([inTrash, inTrash]);
    const condition = { kind: "youPlayedAnotherCardThisTurn" } as const;
    expect(evaluateCondition(twice, condition, ctx({ source: inTrash }))).toBe(false);
  });

  it("a played card that goes to a hidden zone is no longer named, but still counts", () => {
    const state = buildState({ p1: { base: ["a-unit-1"], hand: ["a-unit-5"] } });
    const [unit] = state.players.p1.base as CardInstanceId[];
    const legionCard = state.players.p1.hand[0]!;
    const bounced = produce(state, (draft) => {
      draft.finalizedThisTurn.p1.push(unit!);
      moveCard(draft, unit!, { zone: "hand", seat: "p1" });
    });
    expect(bounced.finalizedThisTurn.p1).toEqual([null]);
    expect(() => assertConservation(bounced)).not.toThrow();
    const condition = { kind: "youPlayedAnotherCardThisTurn" } as const;
    expect(evaluateCondition(bounced, condition, ctx({ source: legionCard }))).toBe(true);
    // Naming a hidden card is a conservation error.
    expect(() =>
      assertConservation({ ...state, finalizedThisTurn: { p1: [legionCard], p2: [] } }),
    ).toThrow(ConservationError);
  });

  it("the record is emptied when a turn starts", () => {
    const state = produce(buildState(), (draft) => {
      draft.finalizedThisTurn.p1.push(draft.players.p1.mainDeck[0]!);
    });
    const next = applyIntent(state, { type: "endTurn", seat: "p1" }, DEFS).state;
    expect(next.finalizedThisTurn).toEqual({ p1: [], p2: [] });
  });

  it("count, hand size, points, turn and bound", () => {
    const { state, p1 } = board();
    const c = ctx({ source: p1[0]!, bindings: { none: [], some: [p1[0]!], zero: 0, two: 2 } });
    const threeOrMore = { op: "gte", value: 3 } as const;
    expect(
      evaluateCondition(
        state,
        { kind: "count", filter: { type: "unit", controller: "friendly" }, compare: threeOrMore },
        c,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        state,
        { kind: "handSize", whose: "you", compare: { op: "eq", value: 2 } },
        c,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        state,
        { kind: "handSize", whose: "opponent", compare: { op: "eq", value: 1 } },
        c,
      ),
    ).toBe(true);
    const scored = produce(state, (draft) => {
      draft.players.p2.points = 6;
    });
    expect(
      evaluateCondition(
        scored,
        { kind: "points", whose: "opponent", compare: { op: "gte", value: 6 } },
        c,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        scored,
        { kind: "points", whose: "you", compare: { op: "gt", value: 0 } },
        c,
      ),
    ).toBe(false);
    expect(evaluateCondition(state, { kind: "turn", whose: "yours" }, c)).toBe(true);
    expect(evaluateCondition(state, { kind: "turn", whose: "opponents" }, c)).toBe(false);
    expect(evaluateCondition(state, { kind: "bound", bound: "none" }, c)).toBe(false);
    expect(evaluateCondition(state, { kind: "bound", bound: "some" }, c)).toBe(true);
    expect(evaluateCondition(state, { kind: "bound", bound: "zero" }, c)).toBe(false);
    expect(evaluateCondition(state, { kind: "bound", bound: "two" }, c)).toBe(true);
    expect(() => evaluateCondition(state, { kind: "bound", bound: "nope" }, c)).toThrow(
      InternalEngineError,
    );
    // #148: "if this kills it" reads the units a Deal brought to lethal damage.
    expect(evaluateCondition(state, { kind: "dealtLethal", bound: "none" }, c)).toBe(false);
    expect(evaluateCondition(state, { kind: "dealtLethal", bound: "some" }, c)).toBe(true);
    expect(() => evaluateCondition(state, { kind: "dealtLethal", bound: "nope" }, c)).toThrow(
      InternalEngineError,
    );
    expect(
      evaluateCondition(
        state,
        {
          kind: "all",
          conditions: [
            { kind: "turn", whose: "yours" },
            { kind: "not", condition: { kind: "bound", bound: "none" } },
          ],
        },
        c,
      ),
    ).toBe(true);
    expect(
      evaluateCondition(
        state,
        {
          kind: "any",
          conditions: [
            { kind: "turn", whose: "opponents" },
            { kind: "bound", bound: "none" },
          ],
        },
        c,
      ),
    ).toBe(false);
  });

  it("source: where the source is, and whether it is on the board", () => {
    const { state, p1 } = board();
    const handCard = state.players.p1.hand[0]!;
    const atBattlefield = { kind: "source", filter: { location: "battlefield" } } as const;
    const onBoard = { kind: "source", filter: { zone: "board" } } as const;
    expect(evaluateCondition(state, atBattlefield, ctx({ source: p1[0]! }))).toBe(true);
    expect(evaluateCondition(state, atBattlefield, ctx({ source: p1[2]! }))).toBe(false);
    expect(evaluateCondition(state, onBoard, ctx({ source: p1[2]! }))).toBe(true);
    expect(evaluateCondition(state, onBoard, ctx({ source: handCard }))).toBe(false);
    expect(evaluateCondition(state, onBoard, ctx({ source: null }))).toBe(false);
  });
});

describe("evaluateAmount", () => {
  it("countOf counts the matching objects", () => {
    const { state, p1 } = board();
    const c = ctx({ source: p1[0]! });
    expect(evaluateAmount(state, { countOf: { type: "unit", controller: "enemy" } }, c)).toBe(3);
    expect(
      evaluateAmount(
        state,
        { countOf: { type: "unit", controller: "enemy", location: "here" } },
        c,
      ),
    ).toBe(2);
    expect(evaluateAmount(state, { countOf: { type: "spell" } }, c)).toBe(0);
  });

  it("numbers, up to, any and bound values", () => {
    const { state } = board();
    const c = ctx({ bindings: { set: [state.players.p1.base[0]!], paid: 3 } });
    expect(evaluateAmount(state, 2, c)).toBe(2);
    expect(evaluateAmount(state, { upTo: 4 }, c)).toBe(4);
    expect(evaluateAmount(state, "any", c)).toBe(Number.POSITIVE_INFINITY);
    expect(evaluateAmount(state, { bound: "set" }, c)).toBe(1);
    expect(evaluateAmount(state, { bound: "paid" }, c)).toBe(3);
  });

  it("a bound name that does not exist is an internal error", () => {
    const { state } = board();
    expect(() => evaluateAmount(state, { bound: "missing" }, ctx())).toThrow(InternalEngineError);
    expect(() => objectsMatching(state, { in: { bound: "missing" } }, ctx())).toThrow(
      InternalEngineError,
    );
    expect(() =>
      objectsMatching(state, { in: { bound: "n" } }, ctx({ bindings: { n: 1 } })),
    ).toThrow(InternalEngineError);
  });
});
