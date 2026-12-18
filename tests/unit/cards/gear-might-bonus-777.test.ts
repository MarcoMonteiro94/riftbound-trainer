import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";

const byName = (name: string) => findCatalogCard(name)!;

describe("Equipment Might Bonus from the catalog overrides (#777)", () => {
  it("gives a printed bonus to gear whose script has none", () => {
    expect(toCardDefinition(byName("Guardian Angel")).mightBonus).toBe(1);
    expect(toCardDefinition(byName("Sterak's Gage")).mightBonus).toBe(3);
    expect(toCardDefinition(byName("Long Sword")).mightBonus).toBe(2);
  });

  it("only names cards that exist and are gear", () => {
    for (const name of Object.keys(CARD_OVERRIDES.mightBonus ?? {})) {
      const card = findCatalogCard(name);
      expect(card, name).toBeDefined();
      expect(card!.type, name).toBe("gear");
    }
  });

  it("agrees with the scripts that set their own bonus", () => {
    for (const [name, script] of Object.entries(CARD_SCRIPTS)) {
      if (script.mightBonus === undefined) continue;
      const override = CARD_OVERRIDES.mightBonus?.[name];
      if (override !== undefined) expect(override, name).toBe(script.mightBonus);
    }
  });
});
