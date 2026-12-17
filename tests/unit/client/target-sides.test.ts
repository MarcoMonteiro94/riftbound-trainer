import { describe, expect, it } from "vitest";
import { cardInstanceId } from "@/lib/sim/engine";
import {
  createScenarioController,
  ONLY_FRIENDLY_TARGETS_WARNING,
  targetSides,
  targetSidesLabel,
} from "@/lib/sim/client";

function playCard(controller: ReturnType<typeof createScenarioController>, name: string) {
  const state = controller.getState();
  const card = state.players.p1.hand.find(
    (id) => controller.defs[state.cards[id]!.defId]?.name === name,
  )!;
  const play = controller
    .legalIntents("p1")
    .find((intent) => intent.type === "playCard" && intent.cardId === card)!;
  controller.dispatch(play);
  return controller.getView("p1");
}

describe("targetSides (#735)", () => {
  it("counts an enemy and a friendly target in the Incinerate scenario", () => {
    const controller = createScenarioController("incinerate");
    const view = playCard(controller, "Incinerate");
    expect(view.pendingDecision).toMatchObject({ kind: "chooseObjects", params: { target: true } });
    const sides = targetSides(view, controller.defs, view.pendingDecision!);
    expect(sides).toEqual({ friendly: 1, enemy: 1, onlyFriendly: false });
    expect(targetSidesLabel(sides!)).toBe("1 friendly · 1 enemy");
  });

  it("marks Disintegrate as friendly-only when no enemy unit is on a battlefield", () => {
    const controller = createScenarioController("disintegrate-friendlies");
    const view = playCard(controller, "Disintegrate");
    const decision = view.pendingDecision!;
    expect(decision).toMatchObject({ kind: "chooseObjects", params: { target: true } });
    const sides = targetSides(view, controller.defs, decision)!;
    expect(sides).toEqual({ friendly: 2, enemy: 0, onlyFriendly: true });
    expect(targetSidesLabel(sides)).toBe("2 friendly · 0 enemy");
    expect(ONLY_FRIENDLY_TARGETS_WARNING).toBe(
      "No enemy targets: only friendly targets are legal.",
    );
  });

  it("returns null for a chooseObjects that is not a target choice", () => {
    const controller = createScenarioController("annie-ready-runes");
    const view = controller.getView("p1");
    expect(view.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(targetSides(view, controller.defs, view.pendingDecision!)).toBeNull();
  });

  it("returns null for Equip targets, which can only be friendly and keep one tap", () => {
    const controller = createScenarioController("equipment");
    const play = controller
      .legalIntents("p1")
      .find(
        (intent) =>
          intent.type === "playCard" &&
          controller.defs[controller.getState().cards[cardInstanceId(intent.cardId)]!.defId]
            ?.name === "Guardian Angel",
      )!;
    controller.dispatch(play);
    const state = controller.getState();
    const gear = state.players.p1.base.find(
      (id) => controller.defs[state.cards[id]!.defId]?.name === "Guardian Angel",
    )!;
    const equip = controller
      .legalIntents("p1")
      .find((intent) => intent.type === "activateAbility" && intent.sourceId === gear)!;
    controller.dispatch(equip);
    const view = controller.getView("p1");
    expect(view.pendingDecision).toMatchObject({ kind: "chooseObjects", params: { target: true } });
    expect(targetSides(view, controller.defs, view.pendingDecision!)).toBeNull();
  });
});
