import { produce, type Draft } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  assertConservation,
  establishControl,
  InternalEngineError,
  markCleanup,
  runTasks,
  score,
  DEFAULT_RULES,
  engineRules,
  type CardInstanceId,
  type GameEvent,
  type GameState,
  type Seat,
} from "@/lib/sim/engine";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { buildState } from "./fixtures/build-state";

const DEFS = DECK_DEFS;

/** p1 has two units in Base so the tests can stand one at each battlefield. */
function base(turnPlayer: Seat = "p1"): GameState {
  return buildState({
    turnPlayer,
    p1: { base: ["a-unit-1", "a-unit-2"] },
    p2: { base: ["b-unit-1"] },
  });
}

/** Battlefield ids, in order. */
function bfs(state: GameState): [CardInstanceId, CardInstanceId] {
  return [state.battlefields[0]!.card, state.battlefields[1]!.card];
}

/** `seat` controls the battlefield at `index` with one of its Base units there. */
function control(state: GameState, index: number, seat: Seat): GameState {
  return produce(state, (draft) => {
    const unit = draft.players[seat].base.find(
      (id) => DEFS[draft.cards[id]!.defId]!.type === "unit",
    )!;
    draft.players[seat].base = draft.players[seat].base.filter((id) => id !== unit);
    const bf = draft.battlefields[index]!;
    bf.units.push(unit);
    bf.controller = seat;
  });
}

function withPoints(state: GameState, seat: Seat, points: number): GameState {
  return produce(state, (draft) => {
    draft.players[seat].points = points;
  });
}

function on(
  state: GameState,
  fn: (draft: Draft<GameState>, events: GameEvent[]) => void,
): { state: GameState; events: GameEvent[] } {
  const events: GameEvent[] = [];
  const next = produce(state, (draft) => fn(draft, events));
  assertConservation(next);
  return { state: next, events };
}

function endTurn(state: GameState) {
  return applyIntent(state, { type: "endTurn", seat: state.turn.turnPlayer }, DEFS);
}

const scored = (events: readonly GameEvent[]) => events.filter((e) => e.kind === "scored");

describe("Hold in the Scoring Step (315.2.b, 471.2)", () => {
  it("p1 controlling one battlefield at the start of its turn gains 1 point", () => {
    const start = control(base("p2"), 0, "p1");
    const [bf0] = bfs(start);
    const { state, events } = endTurn(start);
    expect(state.turn.turnPlayer).toBe("p1");
    expect(state.players.p1.points).toBe(1);
    expect(scored(events)).toEqual([
      { kind: "scored", seat: "p1", battlefield: bf0, method: "hold" },
    ]);
    expect(events).toContainEqual({ kind: "pointsGained", seat: "p1", amount: 1 });
    expect(state.scoredThisTurn).toEqual({ p1: [bf0], p2: [] });
  });

  it("the Hold happens in the Scoring Step of the Beginning Phase", () => {
    const { events } = endTurn(control(base("p2"), 0, "p1"));
    const scoringStep = events.findIndex((e) => e.kind === "stepStarted" && e.step === "scoring");
    const channel = events.findIndex((e) => e.kind === "phaseStarted" && e.phase === "channel");
    const hold = events.findIndex((e) => e.kind === "scored");
    expect(scoringStep).toBeGreaterThan(-1);
    expect(hold).toBeGreaterThan(scoringStep);
    expect(hold).toBeLessThan(channel);
  });

  it("p1 controlling both battlefields gains 2 points, in battlefield order", () => {
    const start = control(control(base("p2"), 0, "p1"), 1, "p1");
    const [bf0, bf1] = bfs(start);
    const { state, events } = endTurn(start);
    expect(state.players.p1.points).toBe(2);
    expect(scored(events).map((e) => e.battlefield)).toEqual([bf0, bf1]);
    expect(state.scoredThisTurn.p1).toEqual([bf0, bf1]);
  });

  it("a Hold at 7 points with one battlefield gives the Final Point (473.1.a.1)", () => {
    const start = withPoints(control(base("p2"), 0, "p1"), "p1", 7);
    const { state, events } = endTurn(start);
    expect(events.some((e) => e.kind === "finalPointDenied")).toBe(false);
    expect(state.players.p1.points).toBe(8);
    // The next Cleanup (the move to the Channel Phase) finds the winner (323.1).
    expect(state.status).toEqual({ kind: "finished", winner: "p1", reason: "victory" });
  });

  it("two Holds at 7 points end the game at 8: the second Hold does not Score (#637)", () => {
    const start = withPoints(control(control(base("p2"), 0, "p1"), 1, "p1"), "p1", 7);
    const [bf0] = bfs(start);
    const { state, events } = endTurn(start);
    expect(state.players.p1.points).toBe(8);
    expect(scored(events).map((e) => e.battlefield)).toEqual([bf0]);
    expect(state.scoredThisTurn.p1).toEqual([bf0]);
    expect(state.status).toEqual({ kind: "finished", winner: "p1", reason: "victory" });
  });

  it("two Holds at 6 points both Score: the Victory Score is not reached before the second", () => {
    const start = withPoints(control(control(base("p2"), 0, "p1"), 1, "p1"), "p1", 6);
    const { state } = endTurn(start);
    expect(state.players.p1.points).toBe(8);
    expect(state.status).toEqual({ kind: "finished", winner: "p1", reason: "victory" });
  });

  it("battlefields the opponent or nobody controls are not Held", () => {
    const start = control(base("p2"), 1, "p2");
    const { state, events } = endTurn(start);
    expect(scored(events)).toEqual([]);
    expect(state.players.p1.points).toBe(0);
    expect(state.players.p2.points).toBe(0);
  });

  it("p1's Hold records nothing for p2, even with p2 controlling the other battlefield", () => {
    const start = control(control(base("p2"), 0, "p1"), 1, "p2");
    const [bf0] = bfs(start);
    const { state, events } = endTurn(start);
    expect(state.scoredThisTurn).toEqual({ p1: [bf0], p2: [] });
    expect(scored(events).every((e) => e.seat === "p1")).toBe(true);
    expect(state.players.p2.points).toBe(0);
  });
});

describe("establishControl and Conquer (190.4, 468.5.d, 471.1)", () => {
  it("conquers a battlefield not Scored this turn: control, 1 point, scored conquer", () => {
    const start = base();
    const [bf0] = bfs(start);
    const { state, events } = on(start, (draft, ev) =>
      establishControl(draft, bf0, "p1", { defs: DEFS, events: ev, rules: DEFAULT_RULES }),
    );
    expect(state.battlefields[0]!.controller).toBe("p1");
    expect(state.players.p1.points).toBe(1);
    expect(state.scoredThisTurn.p1).toEqual([bf0]);
    expect(events).toEqual([
      { kind: "controlEstablished", battlefield: bf0, seat: "p1" },
      { kind: "scored", seat: "p1", battlefield: bf0, method: "conquer" },
      { kind: "pointsGained", seat: "p1", amount: 1 },
    ]);
  });

  it("retaking a battlefield already Scored this turn gives control back but no point (472)", () => {
    const start = base();
    const [bf0] = bfs(start);
    const { state, events } = on(start, (draft, ev) => {
      const ctx = { defs: DEFS, events: ev, rules: DEFAULT_RULES };
      establishControl(draft, bf0, "p1", ctx);
      establishControl(draft, bf0, "p2", ctx);
      establishControl(draft, bf0, "p1", ctx);
    });
    expect(state.battlefields[0]!.controller).toBe("p1");
    expect(state.players.p1.points).toBe(1);
    expect(state.players.p2.points).toBe(1);
    expect(scored(events).filter((e) => e.seat === "p1")).toHaveLength(1);
    expect(events.filter((e) => e.kind === "controlEstablished" && e.seat === "p1")).toHaveLength(
      2,
    );
  });

  it("does nothing when the seat already controls the battlefield (348.2.a, 468.5)", () => {
    const start = control(base(), 0, "p1");
    const [bf0] = bfs(start);
    const { state, events } = on(start, (draft, ev) =>
      establishControl(draft, bf0, "p1", { defs: DEFS, events: ev, rules: DEFAULT_RULES }),
    );
    expect(state).toBe(start);
    expect(events).toEqual([]);
  });

  it("a Conquer at 7 points with the other battlefield not Scored draws instead (473.1.b)", () => {
    const start = withPoints(base(), "p1", 7);
    const [bf0] = bfs(start);
    const deckBefore = start.players.p1.mainDeck.length;
    const handBefore = start.players.p1.hand.length;
    const { state, events } = on(start, (draft, ev) =>
      establishControl(draft, bf0, "p1", { defs: DEFS, events: ev, rules: DEFAULT_RULES }),
    );
    expect(state.players.p1.points).toBe(7);
    expect(state.players.p1.hand).toHaveLength(handBefore + 1);
    expect(state.players.p1.mainDeck).toHaveLength(deckBefore - 1);
    expect(events).toEqual([
      { kind: "controlEstablished", battlefield: bf0, seat: "p1" },
      { kind: "scored", seat: "p1", battlefield: bf0, method: "conquer" },
      { kind: "finalPointDenied", seat: "p1", battlefield: bf0 },
      { kind: "cardsDrawn", seat: "p1", cards: state.players.p1.hand.slice(-1) },
    ]);
    expect(state.scoredThisTurn.p1).toEqual([bf0]);
  });

  it("a Conquer at 7 points after Holding the other battlefield gives the 8th point and wins at the next Cleanup", () => {
    // p1 Holds battlefield 1 (6 → 7) in its Scoring Step.
    const start = withPoints(control(base("p2"), 1, "p1"), "p1", 6);
    const [bf0, bf1] = bfs(start);
    const afterHold = endTurn(start).state;
    expect(afterHold.players.p1.points).toBe(7);
    expect(afterHold.scoredThisTurn.p1).toEqual([bf1]);

    const conquered = on(afterHold, (draft, ev) =>
      establishControl(draft, bf0, "p1", { defs: DEFS, events: ev, rules: DEFAULT_RULES }),
    );
    expect(conquered.events.some((e) => e.kind === "finalPointDenied")).toBe(false);
    expect(conquered.state.players.p1.points).toBe(8);
    expect(conquered.state.status.kind).toBe("playing");

    const cleaned = on(conquered.state, (draft, ev) => {
      markCleanup(draft, "boardChange");
      ev.push(...runTasks(draft, { defs: DEFS, rules: DEFAULT_RULES }));
    });
    expect(cleaned.state.status).toEqual({ kind: "finished", winner: "p1", reason: "victory" });
  });

  it("a denied Final Point with an empty Main Deck burns out as any draw (432)", () => {
    const start = produce(withPoints(base(), "p1", 7), (draft) => {
      draft.players.p1.trash.push(...draft.players.p1.mainDeck);
      draft.players.p1.mainDeck = [];
    });
    const [bf0] = bfs(start);
    const { state, events } = on(start, (draft, ev) =>
      establishControl(draft, bf0, "p1", { defs: DEFS, events: ev, rules: DEFAULT_RULES }),
    );
    expect(state.players.p1.points).toBe(7);
    expect(state.players.p2.points).toBe(1);
    expect(events.map((e) => e.kind)).toEqual([
      "controlEstablished",
      "scored",
      "finalPointDenied",
      "burnOut",
      "pointsGained",
      "cardsDrawn",
    ]);
  });

  it("a denied Final Point that burns out repeatedly ends the game at once, before the Conquer hooks (432.3.c.1)", () => {
    const start = produce(withPoints(withPoints(base(), "p1", 7), "p2", 7), (draft) => {
      draft.players.p1.banishment.push(...draft.players.p1.mainDeck);
      draft.players.p1.mainDeck = [];
    });
    const calls: string[] = [];
    const rules = engineRules({ scoring: { conquer: () => void calls.push("conquer") } });
    const [bf0] = bfs(start);
    const { state, events } = on(start, (draft, ev) =>
      establishControl(draft, bf0, "p1", { defs: DEFS, events: ev, rules }),
    );
    // p2: 7 → 8 (first Burn Out, waits for the Cleanup), 8 → 9 (wins at once).
    expect(state.players.p2.points).toBe(9);
    expect(state.status).toEqual({ kind: "finished", winner: "p2", reason: "victory" });
    expect(events.at(-1)).toEqual({ kind: "gameEnded", winner: "p2", reason: "victory" });
    expect(calls).toEqual([]);
  });

  it("below Victory Score - 1 a Conquer gives the point even with battlefields left", () => {
    const start = withPoints(base(), "p1", 6);
    const [bf0] = bfs(start);
    const { state, events } = on(start, (draft, ev) =>
      establishControl(draft, bf0, "p1", { defs: DEFS, events: ev, rules: DEFAULT_RULES }),
    );
    expect(state.players.p1.points).toBe(7);
    expect(events.some((e) => e.kind === "finalPointDenied")).toBe(false);
  });
});

describe("score (469–473)", () => {
  it("is a no-op for a battlefield the seat already Scored this turn (472)", () => {
    const start = base();
    const [bf0] = bfs(start);
    const { state, events } = on(start, (draft, ev) => {
      const ctx = { defs: DEFS, events: ev, rules: DEFAULT_RULES };
      score(draft, "p1", bf0, "conquer", ctx);
      score(draft, "p1", bf0, "hold", ctx);
    });
    expect(state.players.p1.points).toBe(1);
    expect(scored(events)).toHaveLength(1);
  });

  it("calls the Conquer / Hold hook only when the battlefield is Scored (473.2)", () => {
    const calls: [Seat, CardInstanceId, string][] = [];
    const rules = engineRules({
      scoring: {
        conquer: (_draft, seat, battlefield) => void calls.push([seat, battlefield, "conquer"]),
        hold: (_draft, seat, battlefield) => void calls.push([seat, battlefield, "hold"]),
      },
    });
    const start = base();
    const [bf0, bf1] = bfs(start);
    on(start, (draft, ev) => {
      const ctx = { defs: DEFS, events: ev, rules };
      score(draft, "p1", bf0, "conquer", ctx);
      score(draft, "p1", bf0, "conquer", ctx);
      score(draft, "p1", bf1, "hold", ctx);
    });
    expect(calls).toEqual([
      ["p1", bf0, "conquer"],
      ["p1", bf1, "hold"],
    ]);
  });

  it("throws for a card that is not a battlefield", () => {
    const start = base();
    const notBf = start.players.p1.base[0]!;
    expect(() =>
      on(start, (draft, ev) =>
        score(draft, "p1", notBf, "hold", { defs: DEFS, events: ev, rules: DEFAULT_RULES }),
      ),
    ).toThrow(InternalEngineError);
    expect(() =>
      on(start, (draft, ev) =>
        establishControl(draft, notBf, "p1", { defs: DEFS, events: ev, rules: DEFAULT_RULES }),
      ),
    ).toThrow(InternalEngineError);
  });
});

describe("scoredThisTurn resets every turn (472)", () => {
  it("is empty for both seats at the start of the next turn", () => {
    const start = produce(base(), (draft) => {
      draft.scoredThisTurn.p1 = [draft.battlefields[0]!.card];
      draft.scoredThisTurn.p2 = [draft.battlefields[1]!.card];
    });
    const { state } = endTurn(start);
    expect(state.scoredThisTurn).toEqual({ p1: [], p2: [] });
  });

  it("a battlefield Held last turn can be Scored again this turn", () => {
    const start = control(base("p2"), 0, "p1");
    const [bf0] = bfs(start);
    const t1 = endTurn(start).state; // p1 Holds (1 point)
    const t2 = endTurn(t1).state; // p2's turn
    const t3 = endTurn(t2).state; // p1 Holds again
    expect(t3.players.p1.points).toBe(2);
    expect(t3.scoredThisTurn).toEqual({ p1: [bf0], p2: [] });
  });
});
