import { describe, expect, it } from "vitest";
import { createScenarioController } from "@/lib/sim/client/scenarios";
import type { IntentInput } from "@/lib/sim/engine";

// #768: Azir's activated ability resolves itself with "Resolve triggers automatically".
function activateAzir(auto: boolean) {
  const c = createScenarioController("azir-weaponmaster");
  c.setAutoResolveTriggers(auto);
  const send = (pred: (i: IntentInput) => boolean) => {
    const intent = c.legalIntents("p1").find(pred)!;
    expect(c.dispatch(intent).ok).toBe(true);
  };
  send((i) => i.type === "playCard" && i.cardId === "c99");
  // Guardian Angel is on the chain; both players pass until it resolves.
  for (let g = 0; g < 4 && c.getState().chain.items.length > 0; g += 1) {
    const seat = c.legalIntents("p1").some((i) => i.type === "passPriority") ? "p1" : "p2";
    c.dispatch({ type: "passPriority", seat });
  }
  send((i) => i.type === "activateAbility" && i.sourceId === "c45");
  return c;
}

describe("Azir's activated ability and auto-resolve (#768)", () => {
  it("waits for your pass when the toggle is off", () => {
    const { chain } = activateAzir(false).getState();
    expect(chain.items).toHaveLength(1);
    expect(chain.priority).toBe("p1");
  });

  it("passes for you when the toggle is on", () => {
    const { chain } = activateAzir(true).getState();
    expect(chain.items).toHaveLength(1);
    expect(chain.priority).toBe("p2");
    expect(chain.passes).toEqual(["p1"]);
  });
});
