import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";

const CARDS = ["Irelia - Graceful", "Switcheroo", "Symbol of the Solari"] as const;

describe("engine gaps #393 and #367: registry and rules support", () => {
  it("registers the three cards and marks them Trainer-ready", () => {
    for (const name of CARDS) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});
