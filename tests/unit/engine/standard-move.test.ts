import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  STANDARD_MOVE_DESTINATIONS,
  applyIntent,
  checkIntent,
  engineRules,
  moveCard,
  pushPending,
  IllegalIntentError,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameState,
  type IllegalIntentCode,
  type IntentInput,
  type Location,
  type Seat,
  type StandardMoveRule,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "./fixtures/build-state";

const DEFS: CardDefinitionMap = DECK_DEFS;
const RULES = engineRules({ itemTypes: { testTrigger: { resolve: () => {} } } });

function start(turnPlayer: Seat = "p1"): GameState {
  return buildState({
    turnPlayer,
    p1: { base: ["a-unit-1", "a-unit-2", "a-unit-3"] },
    p2: { base: ["b-unit-1"] },
  });
}

/** Battlefield A (index 0) and B (index 1). */
const bf = (state: GameState, index: number) => state.battlefields[index]!.card;
const atBf = (state: GameState, index: number): Location => ({
  kind: "battlefield",
  id: bf(state, index),
});
const BASE = (seat: Seat): Location => ({ kind: "base", seat });

function unitsInBase(state: GameState, seat: Seat): CardInstanceId[] {
  return state.players[seat].base.filter((id) => DEFS[state.cards[id]!.defId]!.type === "unit");
}

/** A forged state: `unit` sits at battlefield `index`, which its controller controls. */
function atBattlefield(state: GameState, unit: CardInstanceId, index: number): GameState {
  return produce(state, (draft) => {
    moveCard(draft, unit, { zone: "battlefield", battlefield: index, slot: "units" });
    draft.battlefields[index]!.controller = draft.cards[unit]!.controller;
  });
}

const moveIntent = (seat: Seat, unitIds: CardInstanceId[], destination: Location): IntentInput => ({
  type: "standardMove",
  seat,
  unitIds,
  destination,
});

/**
 * Apply `intent` and dry-run it with `checkIntent`: both must agree. Returns
 * the rejection code, or the next state when accepted.
 */
function run(
  state: GameState,
  intent: IntentInput,
  rules = RULES,
): { code: IllegalIntentCode } | { state: GameState } {
  const check = checkIntent(state, intent, DEFS, rules);
  try {
    const result = applyIntent(state, intent, DEFS, rules);
    expect(check).toEqual({ ok: true });
    return { state: result.state };
  } catch (error) {
    if (!(error instanceof IllegalIntentError)) throw error;
    expect(check.ok).toBe(false);
    if (!check.ok) expect(check.error.code).toBe(error.code);
    return { code: error.code };
  }
}

function accepted(state: GameState, intent: IntentInput, rules = RULES): GameState {
  const result = run(state, intent, rules);
  if ("code" in result) throw new Error(`expected acceptance, got ${result.code}`);
  return result.state;
}

function rejected(state: GameState, intent: IntentInput, rules = RULES): IllegalIntentCode {
  const result = run(state, intent, rules);
  if (!("code" in result)) throw new Error("expected a rejection");
  return result.code;
}

describe("standardMove: accepted (144.2–144.4)", () => {
  it("moves a ready Base unit to an empty battlefield, exhausted, Contested by p1", () => {
    const state = start();
    const [unit] = unitsInBase(state, "p1");
    const next = accepted(state, moveIntent("p1", [unit!], atBf(state, 1)));
    expect(next.battlefields[1]!.units).toEqual([unit]);
    expect(next.players.p1.base).not.toContain(unit);
    expect(next.cards[unit!]!.exhausted).toBe(true);
    expect(next.battlefields[1]!.contestedBy).toBe("p1");
  });

  it("emits a unitMoved event per unit", () => {
    const state = start();
    const [unit] = unitsInBase(state, "p1");
    const { events } = applyIntent(state, moveIntent("p1", [unit!], atBf(state, 1)), DEFS, RULES);
    expect(events).toContainEqual({
      kind: "unitMoved",
      unit,
      from: BASE("p1"),
      to: atBf(state, 1),
      by: "p1",
    });
  });

  it("moves two Base units together to battlefield B, both exhausted (144.3)", () => {
    const state = start();
    const [u1, u2] = unitsInBase(state, "p1");
    const next = accepted(state, moveIntent("p1", [u1!, u2!], atBf(state, 1)));
    expect(next.battlefields[1]!.units).toEqual([u1, u2]);
    expect(next.cards[u1!]!.exhausted).toBe(true);
    expect(next.cards[u2!]!.exhausted).toBe(true);
  });

  it("moves a unit from a battlefield back to its Base, exhausted (144.4.b)", () => {
    const base = start();
    const [unit] = unitsInBase(base, "p1");
    const state = atBattlefield(base, unit!, 0);
    const next = accepted(state, moveIntent("p1", [unit!], BASE("p1")));
    expect(next.players.p1.base).toContain(unit);
    expect(next.battlefields[0]!.units).toEqual([]);
    expect(next.cards[unit!]!.exhausted).toBe(true);
  });

  it("moves units from two battlefields to the Base at once (144.3.b)", () => {
    const base = start();
    const [u1, u2] = unitsInBase(base, "p1");
    const state = atBattlefield(atBattlefield(base, u1!, 0), u2!, 1);
    const next = accepted(state, moveIntent("p1", [u1!, u2!], BASE("p1")));
    expect(next.players.p1.base).toEqual(expect.arrayContaining([u1, u2]));
    expect(next.cards[u1!]!.exhausted).toBe(true);
    expect(next.cards[u2!]!.exhausted).toBe(true);
  });

  it("advances seq and leaves the input state untouched", () => {
    const state = start();
    const [unit] = unitsInBase(state, "p1");
    const next = accepted(state, moveIntent("p1", [unit!], atBf(state, 1)));
    expect(next.seq).toBe(state.seq + 1);
    expect(state.cards[unit!]!.exhausted).toBe(false);
    expect(state.players.p1.base).toContain(unit);
  });
});

describe("standardMove: Origin and Destination (144.4)", () => {
  it("rejects Base + battlefield A → battlefield B: A → B is battlefield to battlefield", () => {
    const base = start();
    const [u1, u2] = unitsInBase(base, "p1");
    const state = atBattlefield(base, u2!, 0);
    expect(rejected(state, moveIntent("p1", [u1!, u2!], atBf(state, 1)))).toBe("invalid_location");
  });

  it("rejects a battlefield unit moving to the battlefield it is at", () => {
    const base = start();
    const [unit] = unitsInBase(base, "p1");
    const state = atBattlefield(base, unit!, 0);
    expect(rejected(state, moveIntent("p1", [unit!], atBf(state, 0)))).toBe("invalid_location");
  });

  it("rejects Base → Base", () => {
    const state = start();
    const [unit] = unitsInBase(state, "p1");
    expect(rejected(state, moveIntent("p1", [unit!], BASE("p1")))).toBe("invalid_location");
  });

  it("rejects a move to the opponent's Base", () => {
    const base = start();
    const [unit] = unitsInBase(base, "p1");
    const state = atBattlefield(base, unit!, 0);
    expect(rejected(state, moveIntent("p1", [unit!], BASE("p2")))).toBe("invalid_location");
  });

  it("rejects an unknown battlefield", () => {
    const state = start();
    const [unit] = unitsInBase(state, "p1");
    const intent = moveIntent("p1", [unit!], { kind: "battlefield", id: unit! });
    expect(rejected(state, intent)).toBe("invalid_location");
  });

  it("STANDARD_MOVE_DESTINATIONS can be extended through the rules (Ganking, 144.4.c)", () => {
    const base = start();
    const [unit] = unitsInBase(base, "p1");
    const state = atBattlefield(base, unit!, 0);
    const intent = moveIntent("p1", [unit!], atBf(state, 1));
    expect(rejected(state, intent)).toBe("invalid_location");

    const ganking: StandardMoveRule = ({ from, to }) =>
      from.kind === "battlefield" && to.kind === "battlefield" && from.id !== to.id;
    const rules = engineRules({
      itemTypes: { testTrigger: { resolve: () => {} } },
      standardMoveDestinations: [...STANDARD_MOVE_DESTINATIONS, ganking],
    });
    const next = accepted(state, intent, rules);
    expect(next.battlefields[1]!.units).toEqual([unit]);
  });
});

describe("standardMove: cost and units (144.2, 191.4)", () => {
  it("rejects an exhausted unit with card_exhausted, and nothing changes", () => {
    const base = start();
    const [unit] = unitsInBase(base, "p1");
    const state = produce(base, (draft) => {
      draft.cards[unit!]!.exhausted = true;
    });
    expect(rejected(state, moveIntent("p1", [unit!], atBf(state, 1)))).toBe("card_exhausted");
  });

  it("rejects the whole move when one of the units is exhausted (144.3.c)", () => {
    const base = start();
    const [u1, u2] = unitsInBase(base, "p1");
    const state = produce(base, (draft) => {
      draft.cards[u2!]!.exhausted = true;
    });
    expect(rejected(state, moveIntent("p1", [u1!, u2!], atBf(state, 1)))).toBe("card_exhausted");
  });

  it("rejects p2's unit with not_controller", () => {
    const state = start();
    const [theirs] = unitsInBase(state, "p2");
    expect(rejected(state, moveIntent("p1", [theirs!], atBf(state, 1)))).toBe("not_controller");
  });

  it("rejects a unit p1 owns but p2 controls with not_controller", () => {
    const base = start();
    const [unit] = unitsInBase(base, "p1");
    const state = produce(base, (draft) => {
      draft.cards[unit!]!.controller = "p2";
    });
    expect(rejected(state, moveIntent("p1", [unit!], atBf(state, 1)))).toBe("not_controller");
  });

  it("rejects a card that is not a unit on the board", () => {
    const state = buildState({ p1: { base: ["a-unit-1"], hand: ["a-unit-2"] } });
    const inHand = state.players.p1.hand[0]!;
    expect(rejected(state, moveIntent("p1", [inHand], atBf(state, 1)))).toBe("invalid_target");
    const legend = state.players.p1.legendZone[0]!;
    expect(rejected(state, moveIntent("p1", [legend], atBf(state, 1)))).toBe("invalid_target");
  });

  it("rejects a gear in the Base", () => {
    const state = buildState({ p1: { base: ["a-gear"] } });
    const gear = state.players.p1.base[0]!;
    expect(rejected(state, moveIntent("p1", [gear], atBf(state, 1)))).toBe("invalid_target");
  });

  it("a destination rule cannot let a unit move to where it already is", () => {
    const base = start();
    const [unit] = unitsInBase(base, "p1");
    const state = atBattlefield(base, unit!, 0);
    const anything: StandardMoveRule = () => true;
    const rules = engineRules({ standardMoveDestinations: [anything] });
    expect(rejected(state, moveIntent("p1", [unit!], atBf(state, 0)), rules)).toBe(
      "invalid_location",
    );
    expect(rejected(base, moveIntent("p1", [unit!], BASE("p1")), rules)).toBe("invalid_location");
  });

  it("rejects a rune in the Base", () => {
    const state = buildState({ p1: { runes: ["a-rune-fury"] } });
    const rune = state.players.p1.base[0]!;
    expect(DEFS[state.cards[rune]!.defId]!.type).toBe("rune");
    expect(rejected(state, moveIntent("p1", [rune], atBf(state, 1)))).toBe("invalid_target");
  });

  it("rejects an unknown card id", () => {
    const state = start();
    const intent = moveIntent("p1", ["nope" as CardInstanceId], atBf(state, 1));
    expect(rejected(state, intent)).toBe("card_not_found");
  });

  it("rejects an empty or repeated unit list at the schema", () => {
    const state = start();
    const [unit] = unitsInBase(state, "p1");
    expect(rejected(state, moveIntent("p1", [], atBf(state, 1)))).toBe("invalid_intent");
    expect(rejected(state, moveIntent("p1", [unit!, unit!], atBf(state, 1)))).toBe(
      "invalid_intent",
    );
  });
});

describe("standardMove: timing and Priority (144.1, 312, 411)", () => {
  it("rejects with a chain (Closed State)", () => {
    const base = start();
    const [unit] = unitsInBase(base, "p1");
    const state = produce(base, (draft) => {
      pushPending(draft, {
        kind: "ability",
        controller: "p1",
        payload: { type: "testTrigger" },
        origin: "triggered",
      });
      draft.chain.priority = "p1";
    });
    expect(rejected(state, moveIntent("p1", [unit!], atBf(state, 1)))).toBe("chain_not_empty");
  });

  it("rejects during a Showdown (forged state)", () => {
    const base = start();
    const [unit] = unitsInBase(base, "p1");
    const state = produce(base, (draft) => {
      draft.showdown = {
        battlefield: draft.battlefields[0]!.card,
        kind: "nonCombat",
        focus: "p1",
        focusPasses: [],
        combat: null,
      };
    });
    expect(rejected(state, moveIntent("p1", [unit!], atBf(state, 1)))).toBe("showdown_in_progress");
  });

  it("rejects on the opponent's turn", () => {
    const state = start("p2");
    const [unit] = unitsInBase(state, "p1");
    expect(rejected(state, moveIntent("p1", [unit!], atBf(state, 1)))).toBe("not_your_turn");
  });

  it("rejects outside the Main Phase (Beginning Phase, forged state)", () => {
    const base = start();
    const [unit] = unitsInBase(base, "p1");
    const state = produce(base, (draft) => {
      draft.turn.phase = "beginning";
    });
    expect(rejected(state, moveIntent("p1", [unit!], atBf(state, 1)))).toBe("invalid_phase");
  });

  it("rejects without Priority", () => {
    const base = start();
    const [unit] = unitsInBase(base, "p1");
    const state = produce(base, (draft) => {
      draft.chain.priority = "p2";
    });
    expect(rejected(state, moveIntent("p1", [unit!], atBf(state, 1)))).toBe("no_priority");
  });

  it("rejects before the game starts", () => {
    const base = start();
    const [unit] = unitsInBase(base, "p1");
    const state = produce(base, (draft) => {
      draft.status = { kind: "setup" };
    });
    expect(rejected(state, moveIntent("p1", [unit!], atBf(state, 1)))).toBe("game_not_started");
  });
});
