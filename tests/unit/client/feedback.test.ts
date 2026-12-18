import { describe, expect, it } from "vitest";
import type { GameEvent, GameState } from "@/lib/sim/engine";
import { createScenarioController } from "@/lib/sim/client";
import { buildMatchFeedback } from "@/lib/sim/client/feedback";

const EMPTY_EVENTS: readonly GameEvent[] = [];

function lastEvents(c: ReturnType<typeof createScenarioController>) {
  const log = c.getLog();
  return { events: log.at(-1)!.events, view: c.getView(c.viewer), seq: c.getState().seq };
}

describe("buildMatchFeedback", () => {
  it("flags a card entering the Base and keeps the final state as the source of truth", () => {
    const c = createScenarioController("main-three-runes");
    const state = c.getState();
    const cardId = state.players.p2.hand.find((id) => state.cards[id]!.defId === "a-unit-2")!;
    const intent = c
      .legalIntents("p2")
      .find((i) => i.type === "playCard" && i.cardId === cardId && i.location?.kind === "base")!;
    c.dispatch(intent);
    const log = c.getLog();
    const view = c.getView("p2");
    const feedback = buildMatchFeedback(log.at(-1)!.events, view, c.defs, "p2", c.getState().seq);
    const entered = [...feedback.cards.entries()].filter(([, fb]) => fb.kind === "enter");
    expect(entered).toHaveLength(1);
    expect(view.players.p2.base).toContain(entered[0]![0]);
    expect(feedback.notices).toEqual([]);
  });

  it("announces a turn change from the viewer's side", () => {
    const c = createScenarioController("main-phase");
    c.dispatch({ type: "endTurn", seat: "p1" });
    const { events, view, seq } = lastEvents(c);
    const forP1 = buildMatchFeedback(events, view, c.defs, "p1", seq);
    expect(forP1.turn).toMatchObject({ seat: "p2", number: 2 });
    expect(forP1.notices.map((n) => [n.kind, n.text])).toEqual([["turn", "Opponent's turn"]]);

    const forP2 = buildMatchFeedback(events, c.getView("p2"), c.defs, "p2", seq);
    expect(forP2.notices.map((n) => [n.kind, n.text])).toEqual([["turn", "Your turn"]]);
  });

  it("marks movement and announces a Showdown at the battlefield by name", () => {
    const c = createScenarioController("two-units");
    const intent = c.legalIntents("p1").find((i) => i.type === "standardMove")!;
    c.dispatch(intent);
    const { events, view, seq } = lastEvents(c);
    const feedback = buildMatchFeedback(events, view, c.defs, "p1", seq);
    const moved = [...feedback.cards.values()].filter((fb) => fb.kind === "move");
    expect(moved).toHaveLength(1);
    const bf = view.battlefields.find((b) => b.units.length > 0)!;
    const name = c.defs[view.cards[bf.card]!.defId]!.name;
    expect(feedback.notices).toEqual([
      { key: expect.any(String), kind: "showdown", text: `Showdown at ${name}` },
    ]);
    expect(feedback.battlefields.get(bf.card)?.kind).toBe("showdown");
  });

  it("maps damage, heal, buff and control events to their pieces", () => {
    const c = createScenarioController("incinerate");
    const view = c.getView("p1");
    const bf = view.battlefields.find((b) => b.units.length > 0)!;
    const unit = bf.units[0]!;
    const hostile = { ...bf, contestedBy: "p2" as const };
    const contestedView: GameState = {
      ...view,
      battlefields: view.battlefields.map((b) => (b.card === bf.card ? hostile : b)),
    };
    const events: GameEvent[] = [
      {
        kind: "damageDealt",
        target: unit,
        amount: 2,
        source: null,
        responsible: "p1",
        combat: false,
      },
      { kind: "unitsHealed", units: [unit] },
      { kind: "countersChanged", card: unit, counter: "buff", added: 1, spent: false, by: "p1" },
      {
        kind: "countersChanged",
        card: unit,
        counter: "charge",
        added: 1,
        spent: false,
        by: "p1",
      },
      { kind: "controlEstablished", battlefield: bf.card, seat: "p1" },
    ];
    const feedback = buildMatchFeedback(events, contestedView, c.defs, "p1", 10);
    // The buff is the last event that applies to the unit.
    expect(feedback.cards.get(unit)).toMatchObject({ kind: "buff", amount: 1 });
    expect(feedback.cards.get(unit)?.nonce).toBe("10:2");
    expect(feedback.battlefields.get(bf.card)?.kind).toBe("contested");

    const damageOnly = buildMatchFeedback(events.slice(0, 1), contestedView, c.defs, "p1", 10);
    expect(damageOnly.cards.get(unit)).toMatchObject({ kind: "damage", amount: 2 });
    const healOnly = buildMatchFeedback(events.slice(1, 2), contestedView, c.defs, "p1", 11);
    expect(healOnly.cards.get(unit)).toMatchObject({ kind: "heal", amount: null });
    const controlOnly = buildMatchFeedback(events.slice(4), contestedView, c.defs, "p1", 12);
    expect(controlOnly.battlefields.get(bf.card)?.kind).toBe("contested");
  });

  it("marks an arrival on a Contested battlefield as Contested", () => {
    const c = createScenarioController("incinerate");
    const view = c.getView("p1");
    const bf = view.battlefields.find((b) => b.units.length > 0)!;
    const unit = bf.units[0]!;
    const contested: GameState = {
      ...view,
      battlefields: view.battlefields.map((b) =>
        b.card === bf.card ? { ...b, contestedBy: "p2" as const } : b,
      ),
    };
    const feedback = buildMatchFeedback(
      [{ kind: "playedCardEntered", source: unit, card: unit, seat: "p1" }],
      contested,
      c.defs,
      "p1",
      1,
    );
    expect(feedback.cards.get(unit)?.kind).toBe("enter");
    expect(feedback.battlefields.get(bf.card)?.kind).toBe("contested");
  });

  it("announces scoring once per seat and pulses the score", () => {
    const c = createScenarioController("incinerate");
    const view = c.getView("p1");
    const bf = view.battlefields[0]!;
    const events: GameEvent[] = [
      { kind: "scored", seat: "p1", battlefield: bf.card, method: "conquer" },
      { kind: "pointsGained", seat: "p1", amount: 1 },
    ];
    const forP1 = buildMatchFeedback(events, view, c.defs, "p1", 3);
    expect(forP1.score).toMatchObject({ seat: "p1", amount: 1 });
    expect(forP1.battlefields.get(bf.card)?.kind).toBe("score");
    expect(forP1.notices.map((n) => [n.kind, n.text])).toEqual([["score", "You scored"]]);

    const burnOut: GameEvent[] = [{ kind: "pointsGained", seat: "p2", amount: 1 }];
    const forP1Opponent = buildMatchFeedback(burnOut, view, c.defs, "p1", 4);
    expect(forP1Opponent.score).toMatchObject({ seat: "p2", amount: 1 });
    expect(forP1Opponent.notices.map((n) => [n.kind, n.text])).toEqual([
      ["score", "Opponent scored"],
    ]);
  });

  it("names the battlefield conquered or held, for the note beside it (#537)", () => {
    const c = createScenarioController("incinerate");
    const view = c.getView("p1");
    const bf = view.battlefields[0]!;
    const name = c.defs[view.cards[bf.card]!.defId]!.name;
    const conquered = buildMatchFeedback(
      [
        { kind: "scored", seat: "p1", battlefield: bf.card, method: "conquer" },
        { kind: "pointsGained", seat: "p1", amount: 1 },
      ],
      view,
      c.defs,
      "p1",
      5,
    );
    expect(conquered.conquest).toEqual({
      seat: "p1",
      battlefield: bf.card,
      name,
      method: "conquer",
      amount: 1,
      nonce: expect.any(String),
    });
    const held = buildMatchFeedback(
      [{ kind: "scored", seat: "p2", battlefield: bf.card, method: "hold" }],
      view,
      c.defs,
      "p1",
      6,
    );
    expect(held.conquest).toMatchObject({ seat: "p2", method: "hold", amount: 1 });
    // A point from an effect, with no battlefield, is not a conquest.
    const burn = buildMatchFeedback(
      [{ kind: "pointsGained", seat: "p2", amount: 1 }],
      view,
      c.defs,
      "p1",
      7,
    );
    expect(burn.conquest).toBeNull();
  });

  it("#785: names the other seat Bot in turn, score and result notices", () => {
    const c = createScenarioController("incinerate");
    const view = c.getView("p1");
    const turn = buildMatchFeedback(
      [{ kind: "turnStarted", turnPlayer: "p2", number: 2 }],
      view,
      c.defs,
      "p1",
      1,
      "Bot",
    );
    expect(turn.notices.map((n) => n.text)).toEqual(["Bot's turn"]);
    const score = buildMatchFeedback(
      [{ kind: "pointsGained", seat: "p2", amount: 1 }],
      view,
      c.defs,
      "p1",
      2,
      "Bot",
    );
    expect(score.notices.map((n) => n.text)).toEqual(["Bot scored"]);
    const result = buildMatchFeedback(
      [{ kind: "gameEnded", winner: "p2", reason: "victory" }],
      view,
      c.defs,
      "p1",
      3,
      "Bot",
    );
    expect(result.notices.map((n) => n.text)).toEqual(["Bot wins"]);
  });

  it("announces the result from the viewer's side", () => {
    const c = createScenarioController("incinerate");
    const view = c.getView("p1");
    const ended: GameEvent[] = [{ kind: "gameEnded", winner: "p1", reason: "victory" }];
    expect(buildMatchFeedback(ended, view, c.defs, "p1", 1).notices.map((n) => n.text)).toEqual([
      "You win",
    ]);
    expect(buildMatchFeedback(ended, view, c.defs, "p2", 1).notices.map((n) => n.text)).toEqual([
      "Opponent wins",
    ]);
  });

  it("#666: a batch that ends the game announces no new turn", () => {
    const c = createScenarioController("incinerate");
    const view = c.getView("p1");
    const ended: GameEvent[] = [
      { kind: "turnStarted", turnPlayer: "p2", number: 14 },
      { kind: "gameEnded", winner: "p2", reason: "victory" },
    ];
    const feedback = buildMatchFeedback(ended, view, c.defs, "p1", 1);
    expect(feedback.turn).toBeNull();
    expect(feedback.notices.map((n) => [n.kind, n.text])).toEqual([["result", "Opponent wins"]]);
  });

  it("returns empty feedback for an empty batch", () => {
    const c = createScenarioController("incinerate");
    const feedback = buildMatchFeedback(EMPTY_EVENTS, c.getView("p1"), c.defs, "p1", 0);
    expect(feedback.cards.size).toBe(0);
    expect(feedback.battlefields.size).toBe(0);
    expect(feedback.score).toBeNull();
    expect(feedback.turn).toBeNull();
    expect(feedback.conquest).toBeNull();
    expect(feedback.notices).toEqual([]);
  });
});
