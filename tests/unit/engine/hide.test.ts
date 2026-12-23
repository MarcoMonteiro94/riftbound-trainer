import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  cardInstanceId,
  hashState,
  HIDDEN_DEF_ID,
  intentSchema,
  legalIntents,
  markCleanup,
  projectState,
  settleChain,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { DEFAULT_RULES } from "@/lib/sim/engine/rules";
import { DEFS as BASE_DEFS, makeState } from "./fixtures";

/*
 * 811 Hidden, 422 Hide, 107.3 Facedown Zone, 356.1.b.3 (#63).
 *
 * makeState: p1 controla a mão c3; o battlefield c9 é de p1. Cada teste monta o
 * que precisa em cima disso.
 */

const base = { domains: ["fury" as const], tags: [] };

const DEFS: CardDefinitionMap = {
  ...BASE_DEFS,
  /** Hidden [3][fury] unit. */
  sneak: {
    id: "sneak",
    name: "Sneak",
    type: "unit",
    might: 2,
    energyCost: 3,
    powerCost: ["fury"],
    keywords: [{ id: "hidden" }],
    ...base,
  },
  /** Hidden unit with a mandatory additional cost of [2] ("this costs [2] more"). */
  taxed: {
    id: "taxed",
    name: "Taxed",
    type: "unit",
    might: 2,
    energyCost: 3,
    powerCost: [],
    keywords: [{ id: "hidden" }],
    abilities: [
      {
        id: "tax",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyCost", additional: { cost: { energy: 2 }, optional: false } },
            duration: "permanent",
          },
        ],
      },
    ],
    ...base,
  },
  /** Hidden [2] spell with no effect. */
  trap: {
    id: "trap",
    name: "Trap",
    type: "spell",
    energyCost: 2,
    powerCost: [],
    keywords: [{ id: "hidden" }],
    ...base,
  },
  /** A [0] spell p2 plays to close the state. */
  closer: {
    id: "closer",
    name: "Closer",
    type: "spell",
    energyCost: 0,
    powerCost: [],
    ...base,
  },
};

const BF = cardInstanceId("c9");
const SNEAK = cardInstanceId("c20");
const TAXED = cardInstanceId("c21");
const TRAP = cardInstanceId("c22");
const CLOSER = cardInstanceId("c23");

function addCard(draft: Draft<GameState>, id: CardInstanceId, defId: string, seat: Seat) {
  draft.cards[id] = {
    id,
    defId,
    owner: seat,
    controller: seat,
    exhausted: false,
    damage: 0,
    damageBy: {},
    lastDamage: null,
  };
}

/** p1 controls the battlefield, holds Sneak/Taxed/Trap and has [A] in the pool. */
function start(options: { universal?: number; control?: Seat | null } = {}): GameState {
  return produce(makeState(), (draft) => {
    addCard(draft, SNEAK, "sneak", "p1");
    addCard(draft, TAXED, "taxed", "p1");
    addCard(draft, TRAP, "trap", "p1");
    addCard(draft, CLOSER, "closer", "p2");
    draft.nextInstance = 30;
    draft.players.p1.hand.push(SNEAK, TAXED, TRAP);
    draft.players.p2.hand.push(CLOSER);
    // A unit at the battlefield: the Cleanup keeps the control `control` names (190).
    const guard = cardInstanceId("c24");
    addCard(draft, guard, "unit", "p1");
    draft.battlefields[0]!.units.push(guard);
    draft.battlefields[0]!.controller = options.control === undefined ? "p1" : options.control;
    draft.runePools.p1.universal = options.universal ?? 1;
  });
}

const hide = (
  card: CardInstanceId = SNEAK,
  extra: Partial<Extract<IntentInput, { type: "hide" }>> = {},
): IntentInput => ({ type: "hide", seat: "p1", cardId: card, battlefieldId: BF, ...extra });

function run(state: GameState, intent: IntentInput) {
  return applyIntent(state, intent, DEFS);
}

function rejection(state: GameState, intent: IntentInput): IllegalIntentCode | undefined {
  try {
    run(state, intent);
  } catch (error) {
    return (error as { code?: IllegalIntentCode }).code;
  }
  return undefined;
}

/** The id of the card in the battlefield's Facedown Zone. */
const facedownOf = (state: GameState) => state.battlefields[0]!.facedown!;

/** Moves to turn `n` of `seat` (neutral Main Phase, Priority on them). */
function atTurn(state: GameState, number: number, seat: Seat): GameState {
  return produce(state, (draft) => {
    draft.turn.number = number;
    draft.turn.turnPlayer = seat;
    draft.chain.priority = seat;
  });
}

/** Sneak hidden on turn 1, then the match is at turn 2 (p2's), p1 holding Priority-free. */
function hiddenOnTurnOne(card: CardInstanceId = SNEAK): GameState {
  return run(start(), hide(card)).state;
}

describe("hide (811, 422)", () => {
  it("pays [A] and puts the card in the Facedown Zone of a controlled battlefield", () => {
    const before = start();
    const { state, events } = run(before, hide());
    const hidden = facedownOf(state);
    expect(state.cards[hidden]!.defId).toBe("sneak");
    expect(state.players.p1.hand).not.toContain(SNEAK);
    expect(state.players.p1.hand).toHaveLength(before.players.p1.hand.length - 1);
    expect(state.runePools.p1.universal).toBe(0); // [A] paid
    expect(state.battlefields[0]!.hiddenOnTurn).toBe(1);
    expect(events).toContainEqual({ kind: "cardHidden", seat: "p1", battlefield: BF });
    assertConservation(state);
  });

  it("does not leak the card in the event, nor in the opponent's projection", () => {
    const { state, events } = run(start(), hide());
    expect(JSON.stringify(events)).not.toContain("sneak");
    const hidden = facedownOf(state);
    const theirs = projectState(state, "p2");
    const shown = theirs.battlefields[0]!.facedown!;
    expect(shown).not.toBe(hidden);
    expect(theirs.cards[shown]).toMatchObject({ id: shown, defId: HIDDEN_DEF_ID, owner: "p1" });
    expect(JSON.stringify(theirs)).not.toContain('"sneak"');
    // The controller sees it (107.3.f).
    expect(projectState(state, "p1").cards[hidden]!.defId).toBe("sneak");
  });

  it("works from the Champion Zone too (811.1.a)", () => {
    const state = produce(start(), (draft) => {
      draft.players.p1.hand = draft.players.p1.hand.filter((id) => id !== SNEAK);
      draft.players.p1.championZone.push(SNEAK);
    });
    const after = run(state, hide()).state;
    expect(after.players.p1.championZone).toEqual([]);
    expect(after.cards[facedownOf(after)]!.defId).toBe("sneak");
  });

  it("pays [A] with runes (payWith)", () => {
    const state = produce(start({ universal: 0 }), (draft) => {
      addCard(draft, cardInstanceId("r1"), "rune", "p1");
      draft.players.p1.base.push(cardInstanceId("r1"));
    });
    expect(rejection(state, hide())).toBe("cannot_pay_cost");
    const after = run(
      state,
      hide(SNEAK, { payWith: [{ runeId: "r1", ability: "recycle" }] }),
    ).state;
    expect(after.battlefields[0]!.facedown).not.toBeNull();
  });

  it("rejects a card without Hidden", () => {
    expect(rejection(start(), hide(cardInstanceId("c3")))).toBe("invalid_target");
  });

  it("rejects a card that is not in the hand or Champion Zone of the seat", () => {
    expect(rejection(start(), hide(CLOSER))).toBe("invalid_target");
    expect(rejection(start(), hide(cardInstanceId("nope")))).toBe("card_not_found");
  });

  it("rejects a battlefield the player does not control", () => {
    expect(rejection(start({ control: null }), hide())).toBe("invalid_location");
    expect(rejection(start({ control: "p2" }), hide())).toBe("invalid_location");
  });

  it("rejects an unknown battlefield and a card that is not a battlefield", () => {
    expect(rejection(start(), hide(SNEAK, { battlefieldId: cardInstanceId("nope") }))).toBe(
      "invalid_location",
    );
    expect(rejection(start(), hide(SNEAK, { battlefieldId: TAXED }))).toBe("invalid_location");
  });

  it("rejects a battlefield whose Facedown Zone is occupied (107.3.b)", () => {
    const state = run(start(), hide()).state;
    expect(rejection(state, hide(TAXED))).toBe("invalid_location");
  });

  it("rejects on the opponent's turn", () => {
    const state = atTurn(start(), 2, "p2");
    expect(rejection(state, hide())).toBe("not_your_turn");
  });

  it("rejects in a Closed State", () => {
    const closed = run(
      produce(start(), (draft) => {
        draft.players.p1.hand.push(cardInstanceId("c3b"));
        addCard(draft, cardInstanceId("c3b"), "closer", "p1");
      }),
      { type: "playCard", seat: "p1", cardId: "c3b" },
    ).state;
    expect(closed.chain.items.length).toBeGreaterThan(0);
    expect(
      rejection(
        produce(closed, (d) => void (d.chain.priority = "p1")),
        hide(),
      ),
    ).toBe("chain_not_empty");
  });

  it("rejects without Priority (312.1)", () => {
    const state = produce(start(), (draft) => void (draft.chain.priority = "p2"));
    expect(rejection(state, hide())).toBe("no_priority");
  });

  it("rejects when [A] cannot be paid, leaving the state untouched", () => {
    const state = start({ universal: 0 });
    expect(rejection(state, hide())).toBe("cannot_pay_cost");
  });

  it("is offered by legalIntents, with its payment", () => {
    const state = start();
    const intents = legalIntents(state, "p1", DEFS).filter((i) => i.type === "hide");
    expect(intents).toEqual([
      { type: "hide", seat: "p1", cardId: SNEAK, battlefieldId: BF },
      { type: "hide", seat: "p1", cardId: TAXED, battlefieldId: BF },
      { type: "hide", seat: "p1", cardId: TRAP, battlefieldId: BF },
    ]);
    expect(legalIntents(state, "p2", DEFS).some((i) => i.type === "hide")).toBe(false);
    expect(
      legalIntents(atTurn(run(state, hide()).state, 1, "p1"), "p1", DEFS).some(
        (i) => i.type === "hide",
      ),
    ).toBe(false); // Facedown Zone now occupied
  });

  it("parses with the schema", () => {
    expect(
      intentSchema.safeParse({
        type: "hide",
        seat: "p1",
        cardId: "c20",
        battlefieldId: "c9",
        payWith: [{ runeId: "r1", ability: "exhaust" }],
      }).success,
    ).toBe(true);
    expect(intentSchema.safeParse({ type: "hide", seat: "p1", cardId: "c20" }).success).toBe(false);
  });
});

describe("playing a Hidden card from the Facedown Zone (811.1.b)", () => {
  const play = (card: CardInstanceId, seat: Seat = "p1"): IntentInput => ({
    type: "playCard",
    seat,
    cardId: card,
  });

  it("is rejected on the turn it was hidden", () => {
    const state = hiddenOnTurnOne();
    expect(rejection(state, play(facedownOf(state)))).toBe("invalid_timing");
  });

  it("is accepted from the next turn, ignoring the base cost, even on the opponent's turn", () => {
    const state = atTurn(hiddenOnTurnOne(), 2, "p2");
    const hidden = facedownOf(state);
    // p2 is the Turn Player and holds Priority: p1 has none yet.
    expect(rejection(state, play(hidden))).toBe("no_priority");

    // p2 plays a spell: the state is Closed and p1 gets Priority.
    const played = run(state, play(CLOSER, "p2")).state;
    const closed = run(played, { type: "passPriority", seat: "p2" }).state;
    expect(closed.chain.priority).toBe("p1");
    expect(closed.chain.items.length).toBeGreaterThan(0);
    // p1 has no Energy or Power at all, yet plays the [3][fury] card: Reaction + base cost ignored.
    expect(closed.runePools.p1).toEqual(state.runePools.p1);
    const { state: after, events } = run(closed, play(hidden));
    expect(after.battlefields[0]!.facedown).toBeNull();
    expect(after.battlefields[0]!.hiddenOnTurn).toBeUndefined();
    expect(events).toContainEqual(expect.objectContaining({ kind: "cardPlayed", defId: "sneak" }));
    assertConservation(after);
  });

  it("is accepted on the player's own next turn in a Neutral Open State", () => {
    const state = atTurn(hiddenOnTurnOne(), 3, "p1");
    const after = run(state, play(facedownOf(state))).state;
    expect(after.battlefields[0]!.facedown).toBeNull();
    // A unit resolves at once onto the board.
    const unit = Object.values(after.cards).find((c) => c.defId === "sneak")!;
    // 811.1.d.1: only to the battlefield it was hidden at.
    expect(after.battlefields[0]!.units).toContain(unit.id);
    expect(after.runePools.p1.energy).toBe(0);
  });

  it("reveals the card to the opponent when it is played", () => {
    const state = atTurn(hiddenOnTurnOne(), 3, "p1");
    const after = run(state, play(facedownOf(state))).state;
    const view = projectState(after, "p2");
    expect(Object.values(view.cards).some((card) => card.defId === "sneak")).toBe(true);
  });

  it("can play a hidden spell, which waits on the chain", () => {
    const state = atTurn(hiddenOnTurnOne(TRAP), 3, "p1");
    const after = run(state, play(facedownOf(state))).state;
    expect(after.chain.items).toHaveLength(1);
    expect(after.cards[after.chain.items[0]!.sourceId!]!.defId).toBe("trap");
    expect(after.battlefields[0]!.facedown).toBeNull();
  });

  it("still charges a mandatory additional cost (356.1.b.3)", () => {
    const state = atTurn(hiddenOnTurnOne(TAXED), 3, "p1");
    const hidden = facedownOf(state);
    expect(rejection(state, play(hidden))).toBe("cannot_pay_cost");
    const funded = produce(state, (draft) => void (draft.runePools.p1.energy = 2));
    const after = run(funded, play(hidden)).state;
    expect(after.runePools.p1.energy).toBe(0); // [2] additional, the base [3] ignored
    const tooLittle = produce(state, (draft) => void (draft.runePools.p1.energy = 1));
    expect(rejection(tooLittle, play(hidden))).toBe("cannot_pay_cost");
  });

  it("only the controller may play it", () => {
    const state = atTurn(hiddenOnTurnOne(), 2, "p2");
    const closed = run(state, play(CLOSER, "p2")).state;
    // p2 cannot play p1's facedown card (it is not in p2's hand or Champion Zone).
    expect(
      rejection(
        produce(closed, (d) => void (d.chain.priority = "p2")),
        play(facedownOf(closed), "p2"),
      ),
    ).toBe("invalid_target");
  });

  it("is offered by legalIntents only when playable, never the same turn", () => {
    const sameTurn = hiddenOnTurnOne();
    expect(
      legalIntents(sameTurn, "p1", DEFS).some(
        (i) => i.type === "playCard" && i.cardId === facedownOf(sameTurn),
      ),
    ).toBe(false);
    const later = atTurn(sameTurn, 3, "p1");
    const offered = legalIntents(later, "p1", DEFS).filter(
      (i) => i.type === "playCard" && i.cardId === facedownOf(later),
    );
    expect(offered).toHaveLength(1); // only the battlefield it was hidden at (811.1.d.1)
    expect(offered.every((i) => !("payWith" in i))).toBe(true); // nothing to pay
  });

  it("the cost shown to legalIntents matches what applyIntent charges", () => {
    const state = atTurn(hiddenOnTurnOne(TAXED), 3, "p1");
    const hidden = facedownOf(state);
    const offered = (s: GameState) =>
      legalIntents(s, "p1", DEFS).some((i) => i.type === "playCard" && i.cardId === hidden);
    expect(offered(state)).toBe(false);
    expect(offered(produce(state, (d) => void (d.runePools.p1.energy = 2)))).toBe(true);
  });

  it("legalIntents prices the additional cost of a facedown card and pays it with runes", () => {
    const state = produce(atTurn(hiddenOnTurnOne(TAXED), 3, "p1"), (draft) => {
      for (const id of ["r1", "r2"]) {
        addCard(draft, cardInstanceId(id), "rune", "p1");
        draft.players.p1.base.push(cardInstanceId(id));
      }
    });
    const hidden = facedownOf(state);
    const offered = legalIntents(state, "p1", DEFS).filter(
      (i) => i.type === "playCard" && i.cardId === hidden,
    );
    expect(offered.length).toBeGreaterThan(0);
    for (const intent of offered) {
      expect(intent).toMatchObject({
        payWith: [
          { runeId: "r1", ability: "exhaust" },
          { runeId: "r2", ability: "exhaust" },
        ],
      });
      expect(() => run(state, intent)).not.toThrow();
    }
  });

  it("a card that was not hidden by a Hide keeps its normal cost in hand (811.3)", () => {
    const state = start();
    expect(rejection(state, play(SNEAK))).toBe("cannot_pay_cost");
  });
});

describe("Facedown Zone housekeeping", () => {
  it("sends the card to the trash in the Cleanup when control is lost (107.3.d, #8)", () => {
    const state = hiddenOnTurnOne();
    const lost = produce(state, (draft) => {
      draft.battlefields[0]!.controller = null;
      markCleanup(draft, "boardChange");
    });
    const settled = produce(lost, (draft) => {
      settleChain(draft, { defs: DEFS, rules: DEFAULT_RULES });
    });
    expect(settled.battlefields[0]!.facedown).toBeNull();
    expect(settled.battlefields[0]!.hiddenOnTurn).toBeUndefined();
    expect(settled.players.p1.trash.map((id) => settled.cards[id]!.defId)).toEqual(["sneak"]);
    assertConservation(settled);
  });

  it("is deterministic: the same intent on the same state gives the same state and events", () => {
    const a = run(start(), hide());
    const b = run(start(), hide());
    expect(hashState(a.state)).toBe(hashState(b.state));
    expect(a.events).toEqual(b.events);
  });
});
