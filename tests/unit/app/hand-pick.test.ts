import { describe, expect, it } from "vitest";
import { createScenarioController } from "@/lib/sim/client";
import { pickFromHand } from "@/components/table/decision-layout";

// #684: on a landscape phone, a choice of cards in the player's own hand (a
// discard) moves the decision bar to the top, so the hand stays in sight and
// is tapped directly.
describe("pick from hand (#684)", () => {
  it("is a discard: the options are cards in the deciding player's hand", () => {
    const state = createScenarioController("decision-fallback").getState();
    const decision = state.pendingDecision!;
    expect(decision.kind).toBe("chooseObjects");
    expect(pickFromHand(state, decision, decision.seat)).toBe(true);
  });

  it("is not a choice of units on the table", () => {
    const state = createScenarioController("decision-choose-objects").getState();
    const decision = state.pendingDecision!;
    expect(decision.kind).toBe("chooseObjects");
    expect(pickFromHand(state, decision, decision.seat)).toBe(false);
  });

  it("is not a choice the other seat makes, nor no decision", () => {
    const state = createScenarioController("decision-fallback").getState();
    const decision = state.pendingDecision!;
    const other = decision.seat === "p1" ? "p2" : "p1";
    expect(pickFromHand(state, decision, other)).toBe(false);
    expect(pickFromHand(state, null, decision.seat)).toBe(false);
  });
});
