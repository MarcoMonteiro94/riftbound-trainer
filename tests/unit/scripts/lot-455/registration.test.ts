import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";

const CARDS = [
  "Kraken Hunter",
  "Commander Ledros",
  "Ezreal - Prodigy",
  "Akshan - Mischievous",
] as const;

describe("engine gaps #455: registry and rules support", () => {
  it("registers the four cards and marks them Trainer-ready", () => {
    for (const name of CARDS) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});
