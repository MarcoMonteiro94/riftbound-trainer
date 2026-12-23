import { describe, expect, it } from "vitest";
import { hashState, replay, type CardInstanceId } from "@/lib/sim/engine";
import { createScenarioController, SCENARIO_IDS, SCENARIOS, isScenarioId } from "@/lib/sim/client";

describe("scenarios", () => {
  it.each(SCENARIO_IDS)("%s is reproducible: the same hash on two mounts", (id) => {
    const first = createScenarioController(id);
    const second = createScenarioController(id);
    expect(hashState(first.getState())).toBe(hashState(second.getState()));
    const scenario = SCENARIOS[id];
    if (scenario.baselineState !== undefined) {
      // #1295: the full-board fixture starts from a ready baseline state.
      expect(hashState(first.getState())).toBe(hashState(scenario.baselineState));
    } else {
      expect(hashState(first.getState())).toBe(
        hashState(replay(scenario.config, scenario.intents, scenario.defs).state),
      );
    }
    expect(first.viewer).toBe(scenario.viewer);
    // The prefix is the baseline: nothing to undo yet.
    expect(first.canUndo()).toBe(false);
  });

  it("main-phase leaves p1 in their Main Phase of turn 1", () => {
    const state = createScenarioController("main-phase").getState();
    expect(state.status.kind).toBe("playing");
    expect(state.turn.number).toBe(1);
    expect(state.turn.turnPlayer).toBe("p1");
    expect(state.turn.phase).toBe("main");
  });

  it("opponent-turn gives the turn to p2", () => {
    const state = createScenarioController("opponent-turn").getState();
    expect(state.turn.number).toBe(2);
    expect(state.turn.turnPlayer).toBe("p2");
    expect(state.turn.phase).toBe("main");
  });

  it("spell-on-chain leaves p1's spell on the chain with p1 holding Priority", () => {
    const controller = createScenarioController("spell-on-chain");
    const state = controller.getState();
    expect(state.turn.phase).toBe("main");
    expect(state.chain.items).toHaveLength(1);
    expect(state.chain.items[0]!.kind).toBe("card");
    expect(state.chain.priority).toBe("p1");
    expect(controller.legalIntents("p1").some((i) => i.type === "passPriority")).toBe(true);
    expect(controller.legalIntents("p2").some((i) => i.type === "passPriority")).toBe(false);
  });

  it("showdown opens a Showdown with an empty chain and p1 holding Focus", () => {
    const controller = createScenarioController("showdown");
    const state = controller.getState();
    expect(state.chain.items).toHaveLength(0);
    expect(state.showdown?.focus).toBe("p1");
    expect(controller.legalIntents("p1").some((i) => i.type === "passFocus")).toBe(true);
    expect(controller.legalIntents("p2").some((i) => i.type === "passFocus")).toBe(false);
  });

  it("champion-ready lets p2 play the Chosen Champion from the Champion Zone", () => {
    const controller = createScenarioController("champion-ready");
    const state = controller.getState();
    expect(state.turn.turnPlayer).toBe("p2");
    expect(state.turn.phase).toBe("main");
    const [champion] = state.players.p2.championZone;
    expect(state.cards[champion!]?.defId).toBe("b-champion");
    expect(
      controller.legalIntents("p2").some((i) => i.type === "playCard" && i.cardId === champion),
    ).toBe(true);
  });

  it("isScenarioId narrows a query-string value", () => {
    expect(isScenarioId("main-phase")).toBe(true);
    expect(isScenarioId("nope")).toBe(false);
    expect(isScenarioId(null)).toBe(false);
  });
});

describe("incinerate (starter scenario)", () => {
  it("deals 2 to First Mate at a battlefield with real starter cards", () => {
    const controller = createScenarioController("incinerate");
    const before = controller.getState();
    const cardName = (id: CardInstanceId) => controller.defs[before.cards[id]!.defId]?.name;
    expect(before.turn).toMatchObject({ number: 5, turnPlayer: "p1", phase: "main" });
    const incinerate = before.players.p1.hand.find((id) => cardName(id) === "Incinerate");
    expect(incinerate).toBeDefined();
    const battlefield = before.battlefields.find(
      (field) => cardName(field.card) === "Trifarian War Camp",
    );
    expect(battlefield).toBeDefined();
    const target = battlefield!.units.find((id) => cardName(id) === "First Mate");
    expect(target).toBeDefined();
    expect(
      before.battlefields.some(
        (field) => cardName(field.card) === "Windswept Hillock" && field.units.length > 0,
      ),
    ).toBe(true);

    const play = controller
      .legalIntents("p1")
      .find((intent) => intent.type === "playCard" && intent.cardId === incinerate);
    expect(play).toBeDefined();
    expect(controller.dispatch(play!).ok).toBe(true);
    const decision = controller.getState().pendingDecision!;
    expect(decision.kind).toBe("chooseObjects");
    expect(decision.options).toContain(target);
    expect(decision.options).toHaveLength(2);
    expect(
      controller.dispatch({
        type: "decide",
        seat: "p1",
        decisionId: decision.id,
        answer: [target],
      }).ok,
    ).toBe(true);
    for (let pass = 0; pass < 2; pass++) {
      const priority = controller.getState().chain.priority!;
      expect(controller.dispatch({ type: "passPriority", seat: priority }).ok).toBe(true);
    }
    expect(controller.getState().cards[target!]!.damage).toBe(2);
  });
});

describe("falling-star (issue #619, #1390)", () => {
  it("creates two Reflexive Triggers, each with its own target and window (388.1.a)", () => {
    const controller = createScenarioController("falling-star");
    const before = controller.getState();
    const nameOf = (id: CardInstanceId) => controller.defs[before.cards[id]!.defId]?.name;
    const star = before.players.p1.hand.find((id) => nameOf(id) === "Falling Star");
    expect(star).toBeDefined();
    const targets = before.battlefields.flatMap((field) =>
      field.units.filter((id) => before.cards[id]!.controller === "p2"),
    );
    expect(targets.length).toBeGreaterThanOrEqual(2);
    const [first, second] = targets;
    const play = controller
      .legalIntents("p1")
      .find((intent) => intent.type === "playCard" && intent.cardId === star);
    expect(play).toBeDefined();
    expect(controller.dispatch(play!).ok).toBe(true);
    // The spell itself has no target (388.1.a).
    expect(controller.getState().pendingDecision).toBeNull();
    for (let pass = 0; pass < 2; pass++) {
      const priority = controller.getState().chain.priority!;
      expect(controller.dispatch({ type: "passPriority", seat: priority }).ok).toBe(true);
    }
    // Each Reflexive Trigger chooses its target on finalization, oldest first.
    let decision = controller.getState().pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(decision.options).toContain(first);
    expect(
      controller.dispatch({
        type: "decide",
        seat: "p1",
        decisionId: decision.id,
        answer: [first],
      }).ok,
    ).toBe(true);
    decision = controller.getState().pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(decision.options).toContain(second);
    expect(
      controller.dispatch({
        type: "decide",
        seat: "p1",
        decisionId: decision.id,
        answer: [second],
      }).ok,
    ).toBe(true);
    expect(controller.getState().cards[first!]!.damage).toBe(0);
    expect(controller.getState().cards[second!]!.damage).toBe(0);

    // The newest item resolves first in its own window, with a Cleanup before the other.
    const passBoth = () => {
      for (let pass = 0; pass < 2; pass++) {
        const priority = controller.getState().chain.priority!;
        expect(controller.dispatch({ type: "passPriority", seat: priority }).ok).toBe(true);
      }
    };
    passBoth();
    expect(controller.getState().cards[second!]).toBeUndefined();
    expect(controller.getState().cards[first!]).toMatchObject({ damage: 0 });
    expect(controller.getState().chain.items).toHaveLength(1);
    passBoth();
    expect(controller.getState().cards[first!]).toBeUndefined();
    expect(controller.getState().chain.items).toHaveLength(0);
  });
});

describe("annie-ready-runes (starter scenario)", () => {
  it("Annie - Dark Child asks p1 to ready up to 2 of their exhausted runes", () => {
    const controller = createScenarioController("annie-ready-runes");
    const state = controller.getState();
    const decision = state.pendingDecision;
    expect(decision).toMatchObject({ seat: "p1", kind: "chooseObjects" });
    const options = decision!.options as readonly CardInstanceId[];
    expect(options).toHaveLength(2);
    for (const id of options) {
      expect(state.players.p1.base).toContain(id);
      expect(state.cards[id]!.exhausted).toBe(true);
    }
  });
});
