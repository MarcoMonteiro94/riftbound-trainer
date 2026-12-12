/**
 * `legalIntents` for the Phase 2 intents: `standardMove` (144), `passFocus`
 * (347) and `decide` for a Combat Damage assignment (467.2.c).
 */

import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  isLegalAssignment,
  legalIntents,
  MAX_ASSIGNMENT_CANDIDATES,
  moveCard,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type CombatDamageOption,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import { buildState } from "./fixtures/build-state";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";

const unit = (might: number): CardDefinition => ({
  id: `t-might-${might}`,
  name: `t-might-${might}`,
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
});

const spell = (id: string, timing: "action" | "reaction"): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  timing,
  tags: [],
});

const DEFS: CardDefinitionMap = {
  ...DECK_DEFS,
  ...Object.fromEntries([1, 2, 3].map((might) => [`t-might-${might}`, unit(might)])),
  "t-action": spell("t-action", "action"),
  "t-reaction": spell("t-reaction", "reaction"),
};

const m = (might: number) => `t-might-${might}`;

const types = (intents: readonly IntentInput[]) => [...new Set(intents.map((i) => i.type))];

/** The legal intents of `seat`, each checked against `applyIntent` on the same state. */
function accepted(state: GameState, seat: Seat): IntentInput[] {
  const intents = legalIntents(state, seat, DEFS);
  for (const intent of intents) {
    expect(() => applyIntent(state, intent, DEFS), JSON.stringify(intent)).not.toThrow();
  }
  return intents;
}

const act = (state: GameState, intent: IntentInput) => {
  const next = applyIntent(state, intent, DEFS).state;
  assertConservation(next);
  return next;
};

const moves = (intents: readonly IntentInput[]) =>
  intents.flatMap((i) => (i.type === "standardMove" ? [i] : []));

describe("legalIntents: standardMove (144)", () => {
  /** p1: two ready units and an exhausted one in the Base, one ready unit at the first battlefield. */
  function board() {
    const base = buildState({
      p1: { base: [m(1), m(2), m(3), m(1)], hand: ["t-action"], runes: ["a-rune-fury"] },
      p2: { base: [m(2)] },
    });
    const [u1, u2, tired, away] = base.players.p1.base as [
      CardInstanceId,
      CardInstanceId,
      CardInstanceId,
      CardInstanceId,
    ];
    const [bf1, bf2] = base.battlefields.map((bf) => bf.card) as [CardInstanceId, CardInstanceId];
    const state = produce(base, (draft) => {
      draft.cards[tired]!.exhausted = true;
      moveCard(draft, away, { zone: "battlefield", battlefield: 0, slot: "units" });
      draft.battlefields[0]!.controller = "p1";
    });
    assertConservation(state);
    return { state, u1, u2, tired, away, bf1, bf2 };
  }

  it("offers each ready unit to each valid Destination, then all ready Base units together", () => {
    const { state, u1, u2, away, bf1, bf2 } = board();
    const toBf = (id: CardInstanceId) => ({ kind: "battlefield" as const, id });
    expect(moves(accepted(state, "p1"))).toEqual([
      { type: "standardMove", seat: "p1", unitIds: [u1], destination: toBf(bf1) },
      { type: "standardMove", seat: "p1", unitIds: [u1], destination: toBf(bf2) },
      { type: "standardMove", seat: "p1", unitIds: [u2], destination: toBf(bf1) },
      { type: "standardMove", seat: "p1", unitIds: [u2], destination: toBf(bf2) },
      {
        type: "standardMove",
        seat: "p1",
        unitIds: [away],
        destination: { kind: "base", seat: "p1" },
      },
      { type: "standardMove", seat: "p1", unitIds: [u1, u2], destination: toBf(bf1) },
      { type: "standardMove", seat: "p1", unitIds: [u1, u2], destination: toBf(bf2) },
    ]);
  });

  it("keeps the order fixed: endTurn, playCard, activateRune, standardMove, concede", () => {
    const { state } = board();
    expect(types(accepted(state, "p1"))).toEqual([
      "endTurn",
      "playCard",
      "activateRune",
      "standardMove",
      "concede",
    ]);
  });

  it("offers no standardMove to the player who is not the Turn Player (144.1.a)", () => {
    const { state } = board();
    expect(accepted(state, "p2")).toEqual([{ type: "concede", seat: "p2" }]);
  });

  it("offers no group move with a single ready unit in the Base", () => {
    const { state, u2 } = board();
    const single = produce(state, (draft) => {
      draft.cards[u2]!.exhausted = true;
    });
    expect(moves(accepted(single, "p1")).every((i) => i.unitIds.length === 1)).toBe(true);
  });
});

describe("legalIntents in a Showdown (308.1.a, 335.1, 347)", () => {
  /** p1 moves a unit to the open first battlefield: a Non-Combat Showdown, p1 with Focus. */
  function showdown() {
    const base = buildState({
      p1: { base: [m(2), m(1)], hand: ["t-action", "t-reaction", m(1)] },
      p2: { base: [m(2)], hand: ["t-reaction", "t-action"] },
    });
    const bf = base.battlefields[0]!.card;
    const unitId = base.players.p1.base[0]!;
    const state = act(base, {
      type: "standardMove",
      seat: "p1",
      unitIds: [unitId],
      destination: { kind: "battlefield", id: bf },
    });
    expect(state.showdown).toMatchObject({ battlefield: bf, combat: null });
    return state;
  }

  it("gives the Focus holder passFocus and legally timed cards, never endTurn or standardMove", () => {
    const state = showdown();
    const intents = accepted(state, "p1");
    expect(intents[0]).toEqual({ type: "passFocus", seat: "p1" });
    expect(intents.at(-1)).toEqual({ type: "concede", seat: "p1" });
    expect(intents.some((i) => i.type === "endTurn" || i.type === "standardMove")).toBe(false);
    const played = intents.flatMap((i) =>
      i.type === "playCard" ? [state.cards[i.cardId as CardInstanceId]!.defId] : [],
    );
    expect(played).toEqual(["t-action", "t-reaction"]);
  });

  it("gives the other player only concede", () => {
    expect(accepted(showdown(), "p2")).toEqual([{ type: "concede", seat: "p2" }]);
  });

  it("gives the other player passPriority and Reactions once a chain gives them Priority", () => {
    let state = showdown();
    const action = state.players.p1.hand[0]!;
    state = act(state, { type: "playCard", seat: "p1", cardId: action });
    state = act(state, { type: "passPriority", seat: "p1" });
    expect(state.chain.priority).toBe("p2");
    const intents = accepted(state, "p2");
    expect(types(intents)).toEqual(["passPriority", "playCard", "concede"]);
    for (const intent of intents) {
      if (intent.type === "playCard") {
        expect(state.cards[intent.cardId as CardInstanceId]!.defId).toBe("t-reaction");
      }
    }
    expect(accepted(state, "p1")).toEqual([{ type: "concede", seat: "p1" }]);
  });

  it("passFocus from both players ends the Showdown and brings back endTurn", () => {
    let state = showdown();
    state = act(state, { type: "passFocus", seat: "p1" });
    expect(accepted(state, "p2")[0]).toEqual({ type: "passFocus", seat: "p2" });
    state = act(state, { type: "passFocus", seat: "p2" });
    expect(state.showdown).toBeNull();
    expect(accepted(state, "p1")[0]).toEqual({ type: "endTurn", seat: "p1" });
  });
});

describe("legalIntents with a Combat Damage decision pending (412, 467.2.c)", () => {
  /** Attackers of Might 2 + 1 (sum 3) against three defenders of Might 2: a real choice. */
  function asked() {
    const base = buildState({ p1: { base: [m(2), m(1)] }, p2: { base: [m(2), m(2), m(2)] } });
    const attackers = [...base.players.p1.base];
    const defenders = [...base.players.p2.base];
    const bf = base.battlefields[0]!.card;
    let state = produce(base, (draft) => {
      for (const id of defenders) {
        moveCard(draft, id, { zone: "battlefield", battlefield: 0, slot: "units" });
      }
      draft.battlefields[0]!.controller = "p2";
    });
    state = act(state, {
      type: "standardMove",
      seat: "p1",
      unitIds: attackers,
      destination: { kind: "battlefield", id: bf },
    });
    expect(state.showdown?.combat).not.toBeNull();
    state = act(state, { type: "passFocus", seat: "p1" });
    state = act(state, { type: "passFocus", seat: "p2" });
    expect(state.pendingDecision).toMatchObject({ seat: "p1", kind: "assignCombatDamage" });
    return { state, defenders };
  }

  it("gives the decider only decide and concede, the other only concede", () => {
    const { state } = asked();
    expect(types(accepted(state, "p1"))).toEqual(["decide", "concede"]);
    expect(accepted(state, "p2")).toEqual([{ type: "concede", seat: "p2" }]);
  });

  it("offers the canonical assignment first, then lethal concentrated in other orders", () => {
    const { state, defenders } = asked();
    const [d1, d2, d3] = defenders as [CardInstanceId, CardInstanceId, CardInstanceId];
    const answers = accepted(state, "p1").flatMap((i) => (i.type === "decide" ? [i.answer] : []));
    expect(answers).toEqual([
      { [d1]: 2, [d2]: 1 },
      { [d2]: 2, [d1]: 1 },
      { [d3]: 2, [d1]: 1 },
      { [d1]: 2, [d3]: 1 },
      { [d2]: 2, [d3]: 1 },
      { [d3]: 2, [d2]: 1 },
    ]);
    const option = state.pendingDecision!.options[0] as unknown as CombatDamageOption;
    for (const answer of answers) {
      expect(isLegalAssignment(option.total, option.targets, answer as never).ok).toBe(true);
    }
    expect(answers.length).toBeLessThanOrEqual(MAX_ASSIGNMENT_CANDIDATES);
  });
});
