import { describe, expect, it } from "vitest";
import { hashState, replay } from "@/lib/sim/engine";
import { createScenarioController, SCENARIO_IDS, SCENARIOS, isScenarioId } from "@/lib/sim/client";

describe("scenarios", () => {
  it.each(SCENARIO_IDS)("%s is reproducible: the same hash on two mounts", (id) => {
    const first = createScenarioController(id);
    const second = createScenarioController(id);
    expect(hashState(first.getState())).toBe(hashState(second.getState()));
    const scenario = SCENARIOS[id];
    expect(hashState(first.getState())).toBe(
      hashState(replay(scenario.config, scenario.intents, scenario.defs).state),
    );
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
