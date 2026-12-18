import { describe, expect, it } from "vitest";
import { createScenarioController } from "@/lib/sim/client";

describe("guardian-angel scenario (#632)", () => {
  it("starts at the Combat Damage Step with p1's unit equipped with Guardian Angel", () => {
    const controller = createScenarioController("guardian-angel");
    const state = controller.getState();
    const decision = state.pendingDecision!;
    expect(decision).toMatchObject({ kind: "assignCombatDamage", seat: "p1" });
    const battlefield = state.battlefields.find(
      (field) => field.card === state.showdown!.battlefield,
    )!;
    const attacker = battlefield.units.find((id) => state.cards[id]!.controller === "p1")!;
    expect(
      state.cards[attacker]!.attachments?.map(
        (id) => controller.defs[state.cards[id]!.defId]!.name,
      ),
    ).toEqual(["Guardian Angel"]);
  });

  it("assigning lethal damage in combat kills Guardian Angel instead and recalls the unit exhausted", () => {
    const controller = createScenarioController("guardian-angel");
    const start = controller.getState();
    const battlefield = start.battlefields.find(
      (field) => field.card === start.showdown!.battlefield,
    )!;
    const attacker = battlefield.units.find((id) => start.cards[id]!.controller === "p1")!;
    const defender = battlefield.units.find((id) => start.cards[id]!.controller === "p2")!;
    const gear = start.cards[attacker]!.attachments![0]!;

    const first = start.pendingDecision!;
    // Guardian Angel's printed +1 Might (#777) makes the attacker 3 Might: 2 lethal to the defender, 1 to the other enemy.
    const other = battlefield.units.find(
      (id) => start.cards[id]!.controller === "p2" && id !== defender,
    )!;
    expect(
      controller.dispatch({
        type: "decide",
        seat: "p1",
        decisionId: first.id,
        answer: { [defender]: 2, [other]: 1 },
      }).ok,
    ).toBe(true);
    let state = controller.getState();
    if (state.pendingDecision !== null) {
      expect(state.pendingDecision).toMatchObject({ kind: "assignCombatDamage", seat: "p2" });
      expect(
        controller.dispatch({
          type: "decide",
          seat: "p2",
          decisionId: state.pendingDecision.id,
          answer: { [attacker]: 4 },
        }).ok,
      ).toBe(true);
      state = controller.getState();
    }

    expect(state.cards[attacker]).toMatchObject({ damage: 0, exhausted: true });
    expect(state.players.p1.base).toContain(attacker);
    expect(state.cards[gear]).toBeUndefined();
    expect(state.players.p1.trash.map((id) => state.cards[id]!.defId)).toContain("a-gear");
    expect(state.players.p2.trash.map((id) => state.cards[id]!.defId)).toContain("b-unit-1");
  });
});
