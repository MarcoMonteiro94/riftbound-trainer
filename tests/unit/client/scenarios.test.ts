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

  it("isScenarioId narrows a query-string value", () => {
    expect(isScenarioId("main-phase")).toBe(true);
    expect(isScenarioId("nope")).toBe(false);
    expect(isScenarioId(null)).toBe(false);
  });
});
