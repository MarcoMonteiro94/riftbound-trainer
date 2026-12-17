import { describe, expect, it } from "vitest";
import { createScenarioController } from "@/lib/sim/client";

const ABILITY = "addEnergyForShowdowns";

function setup() {
  const controller = createScenarioController("diana-legend");
  const state = () => controller.getState();
  const legendId = () => state().players.p1.legendZone[0]!;
  const offer = () =>
    controller
      .legalIntents("p1")
      .find((i) => i.type === "activateAbility" && i.abilityId === ABILITY);
  return { controller, state, legendId, offer };
}

describe("#617 Diana's Legend ability in a showdown", () => {
  it("is offered during the showdown with Focus", () => {
    const { state, offer, legendId } = setup();
    expect(state().showdown).not.toBeNull();
    expect(state().showdown?.focus).toBe("p1");
    expect(offer()).toMatchObject({ sourceId: legendId(), seat: "p1" });
  });

  it("exhausts the Legend and adds Showdowns-only energy, with no plain energy", () => {
    const { controller, state, offer, legendId } = setup();
    controller.dispatch(offer()!);
    expect(state().cards[legendId()]!.exhausted).toBe(true);
    const pool = state().runePools.p1;
    expect(pool.energy).toBe(0);
    expect(pool.restricted).toEqual([expect.objectContaining({ only: "showdowns", energy: 1 })]);
    expect(offer()).toBeUndefined();
  });

  it("is deterministic: the same activation on a fresh scenario yields the same state", () => {
    const a = setup();
    const b = setup();
    a.controller.dispatch(a.offer()!);
    b.controller.dispatch(b.offer()!);
    expect(a.state()).toEqual(b.state());
  });

  it("the restricted energy stays out of the plain pool (spending outside a showdown is covered by #307)", () => {
    const { controller, state, offer } = setup();
    controller.dispatch(offer()!);
    expect(state().runePools.p1.energy).toBe(0);
    expect(state().runePools.p1.universal).toBe(0);
  });
});
