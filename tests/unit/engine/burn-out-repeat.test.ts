import { produce } from "immer";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  drawCards,
  engineRules,
  InternalEngineError,
  type CardInstanceId,
  type EngineRules,
  type GameEvent,
  type GameState,
  type ReplacementKind,
} from "@/lib/sim/engine";
import { DEFS, makeState } from "./fixtures";

/* ---------------------------------------------------------------- */
/*  Helpers                                                         */
/* ---------------------------------------------------------------- */

/** The replacement kinds a test adds (`fakeKind`); cleared after each test. */
let extraKinds: Record<string, ReplacementKind> = {};
afterEach(() => {
  extraKinds = {};
});

/** The rules of the current test: the default ones plus its fake kinds. */
const rules = (): EngineRules => engineRules({ replacementKinds: extraKinds });

/** Add a fake kind for this test only. */
function fakeKind(name: string, kind: ReplacementKind): void {
  extraKinds = { ...extraKinds, [name]: kind };
}

/** p1 with an empty Main Deck, `trash` cards in the trash, and the given points. */
function burnOutState(
  { trash = 0, p1 = 0, p2 = 0 }: { trash?: number; p1?: number; p2?: number } = {},
  seed = 42,
): GameState {
  return produce(makeState(seed), (draft) => {
    const zones = draft.players.p1;
    const deck = zones.mainDeck.splice(0);
    zones.trash.push(...deck.slice(0, trash));
    zones.banishment.push(...deck.slice(trash));
    draft.players.p1.points = p1;
    draft.players.p2.points = p2;
  });
}

function draw(state: GameState, count = 1) {
  const events: GameEvent[] = [];
  let drawn: CardInstanceId[] = [];
  const next = produce(state, (draft) => {
    drawn = drawCards(draft, "p1", count, rules(), events);
  });
  return { state: next, events, drawn };
}

const count = (events: GameEvent[], kind: GameEvent["kind"]) =>
  events.filter((e) => e.kind === kind).length;

/* ---------------------------------------------------------------- */
/*  432.3: repeated Burn Out                                        */
/* ---------------------------------------------------------------- */

describe("repeated Burn Out until a win (432.3)", () => {
  it("deck and trash empty, p2 at 0, draw 1: 8 Burn Outs and p2 wins, nothing after gameEnded", () => {
    const { state, events, drawn } = draw(burnOutState());
    expect(count(events, "burnOut")).toBe(8);
    expect(state.players.p2.points).toBe(8);
    expect(state.status).toEqual({ kind: "finished", winner: "p2", reason: "victory" });
    expect(drawn).toEqual([]);
    expect(events.at(-1)).toEqual({ kind: "gameEnded", winner: "p2", reason: "victory" });
    expect(count(events, "gameEnded")).toBe(1);
    // Every Burn Out is followed by its point.
    events.forEach((e, i) => {
      if (e.kind === "burnOut") {
        expect(events[i + 1]).toEqual({ kind: "pointsGained", seat: "p2", amount: 1 });
      }
    });
    assertConservation(state);
  });

  it("p2 at 6: the second point of the sequence wins at once, before any Cleanup, with no card drawn", () => {
    // p2 is the Turn Player: ending the turn walks p1's turn to its Draw Phase.
    const prepared = produce(burnOutState({ p2: 6 }), (draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    const handBefore = prepared.players.p1.hand;
    const { state, events } = applyIntent(prepared, { type: "endTurn", seat: "p2" }, DEFS, rules());

    const ended = events.findIndex((e) => e.kind === "gameEnded");
    expect(ended).toBe(events.length - 1);
    expect(events[ended]).toEqual({ kind: "gameEnded", winner: "p2", reason: "victory" });
    // The Draw Phase's events: two Burn Outs, the win, and no Cleanup in between.
    const drawPhase = events.findIndex((e) => e.kind === "phaseStarted" && e.phase === "draw");
    expect(events.slice(drawPhase + 1)).toEqual([
      { kind: "burnOut", seat: "p1", recycled: 0, pointTo: "p2" },
      { kind: "pointsGained", seat: "p2", amount: 1 },
      { kind: "burnOut", seat: "p1", recycled: 0, pointTo: "p2" },
      { kind: "pointsGained", seat: "p2", amount: 1 },
      { kind: "gameEnded", winner: "p2", reason: "victory" },
    ]);
    expect(state.players.p2.points).toBe(8);
    expect(state.players.p1.hand).toEqual(handBefore);
    expect(state.turn.phase).toBe("draw");
    expect(state.pendingTasks).toEqual([]);
  });

  it("p2 at 7: the first Burn Out takes p2 to 8 without winning; the Cleanup does, and nothing follows", () => {
    // One card in the trash, so the draw completes after the first Burn Out.
    const prepared = produce(burnOutState({ trash: 1, p2: 7 }), (draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    const { state, events } = applyIntent(prepared, { type: "endTurn", seat: "p2" }, DEFS, rules());

    expect(count(events, "burnOut")).toBe(1);
    const gained = events.findIndex((e) => e.kind === "pointsGained");
    expect(events.slice(gained)).toEqual([
      { kind: "pointsGained", seat: "p2", amount: 1 },
      { kind: "cardsDrawn", seat: "p1", cards: state.players.p1.hand.slice(-1) },
      { kind: "cleanup", special: null, reasons: ["phaseTransition"] },
      { kind: "gameEnded", winner: "p2", reason: "victory" },
    ]);
    expect(state.players.p1.hand).toHaveLength(prepared.players.p1.hand.length + 1);
    expect(state.status).toEqual({ kind: "finished", winner: "p2", reason: "victory" });
  });

  it("p2 at 7, deck and trash empty: the first point (8) does not win, the second (9) does at once", () => {
    const { state, events } = draw(burnOutState({ p2: 7 }));
    expect(count(events, "burnOut")).toBe(2);
    expect(state.players.p2.points).toBe(9);
    expect(events.at(-1)).toEqual({ kind: "gameEnded", winner: "p2", reason: "victory" });
  });

  it("a tie at the Victory Score does not stop the sequence; the next point wins", () => {
    // p1 at 8, p2 at 6: 7 (first point), a tie at 8 (no win), then 9 wins.
    const { state, events } = draw(burnOutState({ p1: 8, p2: 6 }));
    expect(count(events, "burnOut")).toBe(3);
    expect(state.players.p2.points).toBe(9);
    expect(state.status).toEqual({ kind: "finished", winner: "p2", reason: "victory" });
  });

  it("an 'opponent gains 0 instead of 1' interceptor applies to the first Burn Out only (432.3.b)", () => {
    fakeKind("test:zeroPoints", {
      applies: (event) => event.kind === "gainPoints" && event.source === "burnOut",
      replace: (event) => (event.kind === "gainPoints" ? [{ ...event, amount: 0 }] : [event]),
    });
    const state: GameState = {
      ...burnOutState(),
      replacements: [
        { id: "zero", kind: "test:zeroPoints", timestamp: 1, sourceId: null, controller: "p2" },
      ],
    };
    const { state: after, events } = draw(state);
    // 1 replaced point (0) + 8 irreplaceable ones.
    expect(count(events, "burnOut")).toBe(9);
    expect(count(events, "pointsGained")).toBe(8);
    const firstBurnOut = events.findIndex((e) => e.kind === "burnOut");
    expect(events[firstBurnOut + 1]).toEqual({
      kind: "burnOut",
      seat: "p1",
      recycled: 0,
      pointTo: "p2",
    });
    expect(after.players.p2.points).toBe(8);
    expect(after.status).toEqual({ kind: "finished", winner: "p2", reason: "victory" });
  });

  it("with a non-empty trash only one Burn Out happens and the draw completes with a recycled card", () => {
    const prepared = burnOutState({ trash: 2 });
    const trash = prepared.players.p1.trash.map((id) => prepared.cards[id]!.defId);
    const { state, events, drawn } = draw(prepared);
    expect(count(events, "burnOut")).toBe(1);
    expect(events).toEqual([
      { kind: "burnOut", seat: "p1", recycled: 2, pointTo: "p2" },
      { kind: "pointsGained", seat: "p2", amount: 1 },
    ]);
    expect(drawn).toHaveLength(1);
    expect(trash).toContain(state.cards[drawn[0]!]!.defId);
    expect(state.players.p1.mainDeck).toHaveLength(1);
    expect(state.players.p2.points).toBe(1);
    expect(state.status).toEqual({ kind: "playing" });
  });

  it("draws the recycled cards, then burns out again when the rest is still missing", () => {
    // Trash of 1, draw 3: Burn Out, take 1, then the deck is empty again.
    const { state, events, drawn } = draw(burnOutState({ trash: 1 }), 3);
    expect(drawn).toHaveLength(1);
    expect(count(events, "burnOut")).toBe(8);
    expect(state.status).toEqual({ kind: "finished", winner: "p2", reason: "victory" });
  });

  it("the same state and seed give the same events and state (determinism)", () => {
    for (const trash of [0, 1, 3]) {
      const a = draw(burnOutState({ trash }, 9), 4);
      const b = draw(burnOutState({ trash }, 9), 4);
      expect(a.events).toEqual(b.events);
      expect(a.state).toEqual(b.state);
      expect(a.drawn).toEqual(b.drawn);
    }
  });

  it("a sequence that can give nobody the win throws after victoryScore + 1 repetitions", () => {
    // p1 far ahead (a state no Cleanup would leave): p2 cannot get more points in time.
    expect(() => draw(burnOutState({ p1: 30 }))).toThrow(InternalEngineError);
  });
});
