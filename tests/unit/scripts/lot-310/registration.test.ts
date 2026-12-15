import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";

const LOT = [
  "Master Yi - Honed",
  "Highlander",
  "Blast of Power",
  "Final Spark",
  "Lux - Lady of Luminosity",
  "Master Yi - Meditative",
  "Zephyr Sage",
  "Lux - Illuminated",
  "Blazing Scorcher",
  "Captain Farron",
  "Chemtech Enforcer",
  "Cleave",
  "Dangerous Duo",
  "Falling Star",
  "Hextech Ray",
  "Flame Chompers",
  "Immortal Phoenix",
];

describe("cards lot #310", () => {
  it("registers every lot script in CARD_SCRIPTS by its canonical name", () => {
    expect(() => CARD_SCRIPT_MODULES).not.toThrow();
    const registered = Object.keys(CARD_SCRIPTS).sort();
    for (const name of LOT) {
      expect(registered, name).toContain(name);
      expect(findCatalogCard(name), name).toBeDefined();
    }
  });

  it("marks every lot card Trainer-ready in rules-support", () => {
    for (const name of LOT) {
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});
