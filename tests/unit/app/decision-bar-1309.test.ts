import { describe, expect, it } from "vitest";
import { createScenarioController } from "@/lib/sim/client";
import { decisionBarForTargets, tableTargetSide } from "@/components/table/decision-layout";
import type { CardInstanceId, PendingDecision } from "@/lib/sim/engine";

// #1309: on a landscape phone the on-table chooseObjects bar goes to the side
// of the table opposite the legal targets; with targets on both sides it
// shrinks to one compact row at the bottom.
describe("on-table target side and bar (#1309)", () => {
  it("puts the bar on the top when every target is on your side (Annie's runes)", () => {
    const controller = createScenarioController("annie-ready-runes-late");
    const state = controller.getState();
    const decision = state.pendingDecision!;
    expect(decision.kind).toBe("chooseObjects");
    expect(tableTargetSide(state, decision, "p1")).toBe("you");
    expect(decisionBarForTargets(state, decision, "p1")).toBe("top");
  });

  it("classifies units on both sides, only yours and only the opponent's", () => {
    const controller = createScenarioController("decision-choose-objects");
    const state = controller.getState();
    const decision = state.pendingDecision!;
    expect(tableTargetSide(state, decision, "p1")).toBe("both");
    expect(decisionBarForTargets(state, decision, "p1")).toBe("compact");
    const ids = decision.options.filter((option): option is string => typeof option === "string");
    const yours = ids.filter((id) => state.cards[id as CardInstanceId]?.controller === "p1");
    const theirs = ids.filter((id) => state.cards[id as CardInstanceId]?.controller === "p2");
    expect(yours.length).toBeGreaterThan(0);
    expect(theirs.length).toBeGreaterThan(0);
    const only = (options: readonly string[]): PendingDecision => ({ ...decision, options });
    expect(tableTargetSide(state, only(yours), "p1")).toBe("you");
    expect(decisionBarForTargets(state, only(yours), "p1")).toBe("top");
    expect(tableTargetSide(state, only(theirs), "p1")).toBe("opponent");
    expect(decisionBarForTargets(state, only(theirs), "p1")).toBe("bottom");
  });

  it("sees Gears in your Base and Equipment attached to your unit on your side", () => {
    const base = createScenarioController("base-gear-1337");
    const baseState = base.getState();
    const gearIds = Object.values(baseState.cards)
      .filter(
        (card) =>
          base.defs[card.defId]?.type === "gear" &&
          baseState.players.p1.base.includes(card.id as CardInstanceId),
      )
      .map((card) => card.id as string);
    expect(gearIds.length).toBeGreaterThan(0);
    const template =
      createScenarioController("decision-choose-objects").getState().pendingDecision!;
    const gearChoice: PendingDecision = { ...template, options: gearIds };
    expect(tableTargetSide(baseState, gearChoice, "p1")).toBe("you");
    expect(decisionBarForTargets(baseState, gearChoice, "p1")).toBe("top");

    const equipped = createScenarioController("guardian-angel");
    const equippedState = equipped.getState();
    const equipment = Object.values(equippedState.cards).find(
      (card) => card.attachedTo !== undefined,
    );
    expect(equipment).toBeDefined();
    const attachedChoice: PendingDecision = { ...template, options: [equipment!.id] };
    expect(tableTargetSide(equippedState, attachedChoice, "p1")).toBe("you");
    expect(decisionBarForTargets(equippedState, attachedChoice, "p1")).toBe("top");
    const attachedOpponent = Object.values(equippedState.cards).find(
      (card) =>
        card.controller === "p1" &&
        equippedState.battlefields.some((bf) => bf.gear.includes(card.id as CardInstanceId)),
    );
    if (attachedOpponent !== undefined) {
      // Same card, but on the opponent's side when the deciding seat is p2.
      const other: PendingDecision = { ...template, seat: "p2", options: [attachedOpponent.id] };
      expect(tableTargetSide(equippedState, other, "p2")).toBe("opponent");
    }
  });

  it("ignores off-board deck peeks, other decision kinds and no decision", () => {
    const look = createScenarioController("decision-look-top");
    const lookState = look.getState();
    expect(tableTargetSide(lookState, lookState.pendingDecision, "p1")).toBeNull();
    expect(decisionBarForTargets(lookState, lookState.pendingDecision, "p1")).toBeNull();

    const yesNo = createScenarioController("decision-yes-no");
    const yesState = yesNo.getState();
    expect(tableTargetSide(yesState, yesState.pendingDecision, "p1")).toBeNull();
    expect(decisionBarForTargets(yesState, yesState.pendingDecision, "p1")).toBeNull();
    expect(tableTargetSide(yesState, null, "p1")).toBeNull();
  });

  it("classifies battlefield targets on your side, the opponent's side and both, with the field bar", () => {
    const own = createScenarioController("decision-targets-own-field");
    const ownState = own.getState();
    expect(tableTargetSide(ownState, ownState.pendingDecision, "p1")).toBe("you");
    expect(decisionBarForTargets(ownState, ownState.pendingDecision, "p1")).toBe("top");

    const theirs = createScenarioController("decision-targets-opponent-field");
    const theirState = theirs.getState();
    expect(tableTargetSide(theirState, theirState.pendingDecision, "p1")).toBe("opponent");
    expect(decisionBarForTargets(theirState, theirState.pendingDecision, "p1")).toBe("bottom");

    const both = createScenarioController("decision-targets-both-field");
    const bothState = both.getState();
    expect(tableTargetSide(bothState, bothState.pendingDecision, "p1")).toBe("both");
    expect(decisionBarForTargets(bothState, bothState.pendingDecision, "p1")).toBe("compact");
  });

  it("mirrors the field bar from the p2 seat: you becomes opponent and top becomes bottom", () => {
    const own = createScenarioController("decision-targets-own-field");
    const ownState = own.getState();
    expect(tableTargetSide(ownState, ownState.pendingDecision, "p2")).toBe("opponent");
    expect(decisionBarForTargets(ownState, ownState.pendingDecision, "p2")).toBe("bottom");

    const theirs = createScenarioController("decision-targets-opponent-field");
    const theirState = theirs.getState();
    expect(tableTargetSide(theirState, theirState.pendingDecision, "p2")).toBe("you");
    expect(decisionBarForTargets(theirState, theirState.pendingDecision, "p2")).toBe("top");

    const both = createScenarioController("decision-targets-both-field");
    const bothState = both.getState();
    expect(tableTargetSide(bothState, bothState.pendingDecision, "p2")).toBe("both");
    expect(decisionBarForTargets(bothState, bothState.pendingDecision, "p2")).toBe("compact");
  });

  it("counts a battlefield without a side as both (compact bar) instead of falling back to the old panel", () => {
    const controller = createScenarioController("decision-choose-objects");
    const state = controller.getState();
    const decision = state.pendingDecision!;
    const battlefield = state.battlefields[0]!;
    expect(battlefield.controller).toBeNull();
    const choice: PendingDecision = { ...decision, options: [battlefield.card] };
    expect(tableTargetSide(state, choice, "p1")).toBe("both");
    expect(decisionBarForTargets(state, choice, "p1")).toBe("compact");
  });

  it("ignores a target that cannot be located so the bar never guesses", () => {
    const controller = createScenarioController("decision-choose-objects");
    const state = controller.getState();
    const decision = state.pendingDecision!;
    const withUnknown: PendingDecision = { ...decision, options: ["missing-card"] };
    expect(tableTargetSide(state, withUnknown, "p1")).toBeNull();
    expect(decisionBarForTargets(state, withUnknown, "p1")).toBeNull();
  });
});
