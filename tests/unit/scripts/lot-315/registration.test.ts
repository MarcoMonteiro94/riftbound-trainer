import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";

const LOT = [
  "Adaptatron",
  "Ahri - Alluring",
  "Block",
  "Discipline",
  "Eclipse Herald",
  "Leona - Radiant Dawn",
  "Poro Herder",
  "Rune Prison",
  "Seal of Focus",
  "Solari Shieldbearer",
  "Sona - Harmonious",
  "Sunlit Guardian",
  "Taric - Protector",
  "Tasty Faefolk",
  "Viktor - Herald of the Arcane",
  "Whiteflame Protector",
];

const BLOCKED_BY_ENGINE_368 = [
  "Blitzcrank - Impassive",
  "Charm",
  "Last Stand",
  "Lee Sin - Ascetic",
  "Siphon Power",
  "Stand United",
  "Zenith Blade",
];

describe("cards lot #315", () => {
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

  it("leaves the cards that need engine gaps from #368 out of the lot", () => {
    for (const name of BLOCKED_BY_ENGINE_368) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(false);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(false);
    }
  });
});
