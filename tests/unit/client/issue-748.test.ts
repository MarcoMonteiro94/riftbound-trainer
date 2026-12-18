import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import {
  createScenarioController,
  optionalClause,
  pendingTriggerOf,
  triggerEffect,
  yesNoQuestion,
} from "@/lib/sim/client";

const rulesOf = (name: string) => findCatalogCard(name)!.rulesText;

describe("trigger printed line (#748)", () => {
  it("shows only the printed line of the ability that triggered", () => {
    const rules = rulesOf("Blast Cone");
    expect(triggerEffect("onPlayMayMoveEnemy", rules, 0)).toEqual({
      text: "When you play this, you may move an enemy unit.",
      optional: true,
    });
    expect(triggerEffect("onMoveEnemyMayStun", rules, 1)).toEqual({
      text: "When you move an enemy unit, you may exhaust this to [Stun] it. (It doesn't deal combat damage this turn.)",
      optional: true,
    });
    expect(triggerEffect("onPlayMayMoveEnemy", rules).text).toBeNull();
  });

  it("reads the optional clause from the triggered line only", () => {
    const rules = rulesOf("Blast Cone");
    expect(optionalClause(rules, 0)).toBe("move an enemy unit");
    expect(optionalClause(rules, 1)).toBe(
      "exhaust this to [Stun] it. (It doesn't deal combat damage this turn.)",
    );
    expect(optionalClause(rules)).toBeNull();
    const decision = createScenarioController("two-trigger-lines-748").getState().pendingDecision!;
    expect(yesNoQuestion(decision, { name: "Blast Cone", rulesText: rules, printedLine: 0 })).toBe(
      "Blast Cone: move an enemy unit?",
    );
  });

  it("keeps the printed line on the pending trigger of a two-line card", () => {
    const c = createScenarioController("trigger-order-748");
    const decision = c.getState().pendingDecision!;
    expect(decision.kind).toBe("orderItems");
    const ids = decision.options as string[];
    const demacian = ids
      .map((id) => pendingTriggerOf(c.getState(), id)!)
      .find((trigger) => trigger.abilityId === "onHoldMayReturn")!;
    expect(demacian.printedLine).toBe(2);
    expect(
      triggerEffect(demacian.abilityId, rulesOf("Demacian Standard"), demacian.printedLine),
    ).toEqual({
      text: "When you hold here, you may return this to its owner's hand.",
      optional: true,
    });
  });
});
