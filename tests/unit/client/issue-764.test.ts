import { describe, expect, it } from "vitest";
import { equipIntentFor, equipableCards, suggestedAssignment } from "@/lib/sim/client";
import { createScenarioController } from "@/lib/sim/client/scenarios";
import { isLegalAssignment, type CardInstanceId, type IntentInput } from "@/lib/sim/engine";

// #764: Equip and Combat Damage with fewer clicks.
type Controller = ReturnType<typeof createScenarioController>;

const nameOf = (c: Controller, id: string) =>
  c.defs[c.getState().cards[id as CardInstanceId]!.defId]!.name;
const must = (c: Controller, intent: IntentInput) => {
  const r = c.dispatch(intent);
  expect(r.ok, JSON.stringify(r)).toBe(true);
};

describe("Equip resolves itself with 'Resolve triggers automatically' (#764)", () => {
  function equipGuardianAngel(auto: boolean): Controller {
    const c = createScenarioController("equipment");
    c.setAutoResolveTriggers(auto);
    const play = c
      .legalIntents("p1")
      .find((i) => i.type === "playCard" && nameOf(c, i.cardId) === "Guardian Angel")!;
    must(c, play);
    const [source] = equipableCards(c.legalIntents("p1"));
    expect(source).toBeDefined();
    must(c, equipIntentFor(c.legalIntents("p1"), source!)!);
    // Guardian Angel asks for the unit to attach to: the first legal one.
    const pending = c.getView("p1").pendingDecision;
    expect(pending?.kind).toBe("chooseObjects");
    const choice = c.legalIntents("p1").find((i) => i.type === "decide")!;
    must(c, choice);
    return c;
  }

  it("keeps the manual Resolve when the toggle is off", () => {
    const state = equipGuardianAngel(false).getState();
    expect(state.chain.items).toHaveLength(1);
    expect(state.chain.priority).toBe("p1");
  });

  it("passes for you once the Equip is on the chain", () => {
    const c = equipGuardianAngel(true);
    const { chain } = c.getState();
    expect(chain.items).toHaveLength(1);
    expect(chain.priority).toBe("p2");
    expect(chain.passes).toEqual(["p1"]);
    must(c, { type: "passPriority", seat: "p2" });
    expect(c.getState().chain.items).toHaveLength(0);
  });
});

describe("suggested combat damage split (#764)", () => {
  const targets = [
    { id: "a", lethalRemaining: 3, priority: 0 },
    { id: "b", lethalRemaining: 3, priority: 0 },
  ];

  it("is legal when nobody can die: all the damage lands on one unit", () => {
    const split = suggestedAssignment(2, targets);
    expect(split).toEqual({ a: 2 });
    expect(isLegalAssignment(2, targets, split).ok).toBe(true);
  });

  it("gives lethal in order and the leftover to the last unit", () => {
    const split = suggestedAssignment(5, targets);
    expect(isLegalAssignment(5, targets, split).ok).toBe(true);
    expect(split).toEqual({ a: 3, b: 2 });
  });
});
