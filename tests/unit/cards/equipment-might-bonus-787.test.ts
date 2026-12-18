import { describe, expect, it } from "vitest";
import { findCatalogCard } from "@/lib/sim/cards/catalog";
import { CARD_OVERRIDES, toCardDefinition } from "@/lib/sim/cards/to-card-definition";

const byName = (name: string) => findCatalogCard(name)!;

/**
 * #787: confirmed against the official card text (Riftbound card gallery and
 * Spiritforged printings) the Might Bonus read from the images in overrides.json.
 */
describe("Confirmed Equipment Might Bonus values (#787)", () => {
  it.each([
    ["Boneshiver", 2],
    ["Edge of Night", 2],
    ["Experimental Hexplate", 1],
    ["Forgefire Cape", 3],
  ] as const)("%s gives +%i Might", (name, bonus) => {
    expect(CARD_OVERRIDES.mightBonus?.[name]).toBe(bonus);
    expect(toCardDefinition(byName(name)).mightBonus).toBe(bonus);
  });
});
