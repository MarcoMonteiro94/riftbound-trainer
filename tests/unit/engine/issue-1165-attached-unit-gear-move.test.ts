import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  IllegalIntentError,
  addEffect,
  applyIntent,
  assertConservation,
  checkIntent,
  legalIntents,
  markCleanup,
  moveCard,
  moveUnits,
  runTasks,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type IntentInput,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "./fixtures/build-state";

const DEFS: CardDefinitionMap = DECK_DEFS;

/**
 * p1's Base with a gear Attached to a unit, the gear made a unit gear by a
 * `unitGear` effect (Orianna - Lady of Clockwork / Experimental Hexplate).
 */
function attachedUnitGear() {
  const base = buildState({
    p1: { base: ["a-unit-1", "a-gear"] },
    p2: { base: ["b-unit-1"] },
  });
  const [unit, gear] = base.players.p1.base as [CardInstanceId, CardInstanceId];
  const legend = base.players.p1.legendZone[0]!;
  const state = produce(base, (draft) => {
    draft.cards[gear]!.attachedTo = unit;
    draft.cards[gear]!.attachedTurn = draft.turn.number;
    draft.cards[unit]!.attachments = [gear];
    addEffect(draft, DEFS, {
      sourceId: legend,
      target: gear,
      op: { kind: "unitGear", might: 1 },
      duration: "whileSourceOnBoard",
    });
  });
  assertConservation(state);
  return { state, unit, gear };
}

function standardMove(state: GameState, unitIds: CardInstanceId[]): IntentInput {
  return {
    type: "standardMove",
    seat: "p1",
    unitIds,
    destination: { kind: "battlefield", id: state.battlefields[0]!.card },
  };
}

/** `applyIntent` and `checkIntent` agree on the rejection code. */
function rejectCode(state: GameState, intent: IntentInput): string {
  const check = checkIntent(state, intent, DEFS, DEFAULT_RULES);
  expect(check.ok).toBe(false);
  let code = "";
  try {
    applyIntent(state, intent, DEFS, DEFAULT_RULES);
  } catch (error) {
    if (!(error instanceof IllegalIntentError)) throw error;
    code = error.code;
  }
  expect(code).not.toBe("");
  if (!check.ok) expect(check.error.code).toBe(code);
  return code;
}

describe("#1165: an Attached card cannot Standard Move on its own (718.5.c/459.1)", () => {
  it("rejects standardMove of an Attached unit gear instead of leaving its Top-Most Card behind", () => {
    const { state, unit, gear } = attachedUnitGear();
    const code = rejectCode(state, standardMove(state, [gear]));
    expect(code).toBe("invalid_target");
    // The state is untouched: the gear still shares the host unit's Location in the Base.
    expect(state.cards[gear]!.attachedTo).toBe(unit);
    expect(state.players.p1.base).toContain(unit);
    expect(state.players.p1.base).toContain(gear);
    assertConservation(state);
  });

  it("legalIntents offers no standardMove for the Attached unit gear, while the host unit can still Move", () => {
    const { state, unit, gear } = attachedUnitGear();
    const intents = legalIntents(state, "p1", DEFS, DEFAULT_RULES);
    const moves = intents.flatMap((intent) => (intent.type === "standardMove" ? [intent] : []));
    expect(moves.some((intent) => intent.unitIds.includes(gear))).toBe(false);
    expect(moves.some((intent) => intent.unitIds.includes(unit))).toBe(true);
  });

  it("moving the Top-Most Card still carries its Attached unit gear (718.5.c)", () => {
    const { state, unit, gear } = attachedUnitGear();
    const next = applyIntent(state, standardMove(state, [unit]), DEFS, DEFAULT_RULES).state;
    assertConservation(next);
    expect(next.battlefields[0]!.units).toContain(unit);
    expect(next.battlefields[0]!.gear).toContain(gear);
    expect(next.cards[gear]!.attachedTo).toBe(unit);
    expect(next.players.p1.base).not.toContain(gear);
    const moves = legalIntents(next, "p1", DEFS, DEFAULT_RULES).flatMap((intent) =>
      intent.type === "standardMove" ? [intent] : [],
    );
    expect(moves.some((intent) => intent.unitIds.includes(gear))).toBe(false);
  });

  it("moving the Attached unit gear as an effect target detaches it first instead of splitting the pair", () => {
    const { state, unit, gear } = attachedUnitGear();
    const destination = { kind: "battlefield" as const, id: state.battlefields[0]!.card };
    const events: GameEvent[] = [];
    const next = produce(state, (draft: Draft<GameState>) => {
      moveUnits(
        draft,
        [gear],
        destination,
        { cause: "effect", defs: DEFS, rules: DEFAULT_RULES },
        events,
      );
    });
    assertConservation(next);
    expect(next.players.p1.base).toContain(unit);
    expect(next.battlefields[0]!.units).toContain(gear);
    expect(next.cards[gear]!.attachedTo).toBeUndefined();
    expect(next.cards[unit]!.attachments).toBeUndefined();
  });

  it("a Cleanup recall of a gear with Attachments takes them along (323.6, 718.5.c)", () => {
    const base = buildState({
      p1: { base: ["a-gear", "a-gear"] },
      p2: { base: ["b-unit-1"] },
    });
    const [top, attachment] = base.players.p1.base as [CardInstanceId, CardInstanceId];
    const legend = base.players.p1.legendZone[0]!;
    const state = produce(base, (draft) => {
      moveCard(draft, top, { zone: "battlefield", battlefield: 0, slot: "gear" });
      moveCard(draft, attachment, { zone: "battlefield", battlefield: 0, slot: "gear" });
      draft.cards[attachment]!.attachedTo = top;
      draft.cards[attachment]!.attachedTurn = draft.turn.number;
      draft.cards[top]!.attachments = [attachment];
      addEffect(draft, DEFS, {
        sourceId: legend,
        target: top,
        op: { kind: "unitGear", might: 1 },
        duration: "whileSourceOnBoard",
      });
      markCleanup(draft, "moveCompleted");
    });
    assertConservation(state);
    const events: GameEvent[] = [];
    const next = produce(state, (draft: Draft<GameState>) => {
      events.push(...runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES }));
    });
    assertConservation(next);
    expect(next.players.p1.base).toContain(top);
    expect(next.players.p1.base).toContain(attachment);
    expect(next.battlefields[0]!.gear).toEqual([]);
    expect(next.cards[attachment]!.attachedTo).toBe(top);
    expect(next.cards[top]!.attachments).toEqual([attachment]);
    expect(events).toContainEqual({ kind: "recalled", card: top, seat: "p1" });
  });
});
