import { describe, expect, it } from "vitest";
import {
  buildTableView,
  createMatchController,
  createScenarioController,
  DEFAULT_PRACTICE_DECKS,
  isPracticeDeckId,
  practiceConfig,
  practiceMatchSetup,
  PRACTICE_DECKS,
  seatToAct,
} from "@/lib/sim/client";
import { DECK_DEFS, duelConfig } from "@/lib/sim/client/fixtures/decks";
import { starterConfig, starterMatchSetup } from "@/lib/sim/cards";
import type { GameState } from "@/lib/sim/engine";

describe("seatToAct", () => {
  it("is the seat whose mulligan is still pending, in seat order", () => {
    const controller = createMatchController({
      config: duelConfig(1),
      defs: DECK_DEFS,
      viewer: "p1",
    });
    const state = controller.getState();
    expect(state.turn.phase).toBe("mulligan");
    expect(state.turn.mulliganPending).toEqual({ p1: true, p2: true });
    expect(seatToAct(state)).toBe("p1");
    expect(controller.dispatch({ type: "mulligan", seat: "p1", cardIds: [] }).ok).toBe(true);
    expect(seatToAct(controller.getView("p1"))).toBe("p2");
    expect(controller.dispatch({ type: "mulligan", seat: "p2", cardIds: [] }).ok).toBe(true);
  });

  it("is the First Player once both mulligans are done", () => {
    const controller = createMatchController({
      config: duelConfig(7),
      defs: DECK_DEFS,
      viewer: "p1",
    });
    expect(controller.dispatch({ type: "mulligan", seat: "p1", cardIds: [] }).ok).toBe(true);
    expect(controller.dispatch({ type: "mulligan", seat: "p2", cardIds: [] }).ok).toBe(true);
    const state = controller.getState();
    expect(state.turn.phase).toBe("ready");
    expect(seatToAct(state)).toBe(state.turn.firstPlayer);
  });

  it("follows Priority in the game: ending p1's turn gives it to p2", () => {
    const controller = createScenarioController("main-phase");
    expect(seatToAct(controller.getState())).toBe("p1");
    expect(controller.dispatch({ type: "endTurn", seat: "p1" }).ok).toBe(true);
    expect(seatToAct(controller.getState())).toBe("p2");
  });

  it("reads the same from any seat's projection", () => {
    const controller = createScenarioController("spell-on-chain");
    const actor = seatToAct(controller.getState());
    expect(seatToAct(controller.getView("p1"))).toBe(actor);
    expect(seatToAct(controller.getView("p2"))).toBe(actor);
  });

  it("puts a pending decision first, and nobody acts once the game is over", () => {
    const state = createScenarioController("main-phase").getState();
    const deciding = {
      ...state,
      pendingDecision: { ...({} as NonNullable<GameState["pendingDecision"]>), seat: "p2" },
    } as GameState;
    expect(seatToAct(deciding)).toBe("p2");
    const over = { ...state, status: { kind: "finished", winner: "p1", reason: "concede" } };
    expect(seatToAct(over as GameState)).toBeNull();
  });
});

describe("practice decks", () => {
  it("offers the two real starters, with unique known ids", () => {
    expect(PRACTICE_DECKS.map((deck) => deck.id)).toEqual(["annie", "garen"]);
    for (const id of PRACTICE_DECKS.map((deck) => deck.id)) expect(isPracticeDeckId(id)).toBe(true);
    expect(isPracticeDeckId("a")).toBe(false);
    expect(isPracticeDeckId("nope")).toBe(false);
  });

  it("the default pair is Annie × Garen through starterMatchSetup", () => {
    expect(DEFAULT_PRACTICE_DECKS).toEqual({ p1: "annie", p2: "garen" });
    expect(practiceConfig(3, DEFAULT_PRACTICE_DECKS)).toEqual(starterConfig(3));
    expect(practiceMatchSetup(3, DEFAULT_PRACTICE_DECKS)).toEqual(starterMatchSetup(3));
  });

  it("every pair of starters starts a match, each side with its own deck", () => {
    for (const a of PRACTICE_DECKS) {
      for (const b of PRACTICE_DECKS) {
        const setup = practiceMatchSetup(5, { p1: a.id, p2: b.id });
        const controller = createMatchController({ ...setup, viewer: "p1" });
        const state = controller.getState();
        const legend = (seat: "p1" | "p2") =>
          state.cards[state.players[seat].legendZone[0]!]!.defId;
        expect(legend("p1")).toBe(a.list.legend);
        expect(legend("p2")).toBe(b.list.legend);
        for (const id of state.players.p1.hand)
          expect(setup.defs[state.cards[id]!.defId]).toBeDefined();
      }
    }
  });
});

describe("buildTableView with the full state (practice reveal)", () => {
  it("shows the opponent's hand and lists their Main Deck top first", () => {
    const controller = createScenarioController("main-phase");
    const full = controller.getState();
    const table = buildTableView(full, DECK_DEFS, "p1", undefined, { revealOpponentDeck: true });
    expect(table.opponent.hand.length).toBeGreaterThan(0);
    expect(table.opponent.hand.every((card) => !card.hidden)).toBe(true);
    expect(table.opponent.mainDeck?.map((card) => card.id)).toEqual(full.players.p2.mainDeck);
    expect(table.you.mainDeck).toBeNull();
  });

  it("keeps the deck unlisted and the hand hidden without reveal", () => {
    const controller = createScenarioController("main-phase");
    const table = buildTableView(controller.getView("p1"), DECK_DEFS, "p1");
    expect(table.opponent.mainDeck).toBeNull();
    expect(table.opponent.hand.every((card) => card.hidden)).toBe(true);
  });
});
