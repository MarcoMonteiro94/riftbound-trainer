import { describe, expect, it } from "vitest";
import {
  CardCatalogError,
  findCatalogCard,
  toCardDefinition,
  type CardOverrides,
  type CatalogCard,
} from "@/lib/sim/cards";
import { forbidNetwork } from "./no-network";

forbidNetwork();

const NO_OVERRIDES: CardOverrides = { powerCost: {}, textSource: {} };

function catalogCard(name: string): CatalogCard {
  const card = findCatalogCard(name);
  if (card === undefined) throw new Error(`${name} is not in the catalog`);
  return card;
}

const multiDomain: CatalogCard = {
  name: "Test Multi",
  type: "unit",
  supertype: null,
  domains: ["fury", "order"],
  energyCost: 3,
  powerCount: 2,
  powerCostVerified: false,
  might: 3,
  tags: [],
  rulesText: [],
  printedKeywords: [],
  prints: [
    {
      riftbound_id: "tst-001-100",
      set: "TST",
      alternateArt: false,
      overnumbered: false,
      signature: false,
    },
  ],
};

describe("toCardDefinition", () => {
  it("pays the Power of a single-domain unit with its domain", () => {
    const jinx = catalogCard("Jinx - Rebel");
    expect(jinx.powerCount).toBe(1);
    expect(toCardDefinition(jinx)).toEqual({
      id: "jinx-rebel",
      name: "Jinx - Rebel",
      type: "unit",
      domains: ["chaos"],
      energyCost: 5,
      powerCost: ["chaos"],
      might: 5,
      tags: ["Jinx", "Zaun"],
    });
  });

  it("rejects a multi-domain card with Power and no override, citing its name", () => {
    expect(() => toCardDefinition(multiDomain, NO_OVERRIDES)).toThrow(CardCatalogError);
    expect(() => toCardDefinition(multiDomain, NO_OVERRIDES)).toThrow(/"Test Multi"/);
    const real = catalogCard("Daisy!");
    expect(real.powerCostVerified).toBe(false);
    expect(() => toCardDefinition(real, NO_OVERRIDES)).toThrow(/Daisy!/);
  });

  it("reads the Power cost of a multi-domain card from the override", () => {
    const overrides: CardOverrides = {
      ...NO_OVERRIDES,
      powerCost: { "Test Multi": ["order", "fury"] },
    };
    expect(toCardDefinition(multiDomain, overrides).powerCost).toEqual(["order", "fury"]);
  });

  it("rejects an override with the wrong count or a domain the card does not have", () => {
    expect(() =>
      toCardDefinition(multiDomain, { ...NO_OVERRIDES, powerCost: { "Test Multi": ["fury"] } }),
    ).toThrow(/Test Multi/);
    expect(() =>
      toCardDefinition(multiDomain, {
        ...NO_OVERRIDES,
        powerCost: { "Test Multi": ["fury", "calm"] },
      }),
    ).toThrow(/calm/);
  });

  it("derives the timing from a printed [Action] or [Reaction]", () => {
    const spells = [catalogCard("Acceptable Losses"), catalogCard("Janna - Savior")];
    expect(spells.map((card) => toCardDefinition(card).timing)).toEqual(["action", "reaction"]);
    expect(toCardDefinition(catalogCard("Jinx - Rebel"))).not.toHaveProperty("timing");
    expect(toCardDefinition(catalogCard("Cloth Armor")).timing).toBe("reaction"); // Quick-Draw, 819.1.b
    const divining = catalogCard("Divining Shells");
    expect(divining.rulesText.some((line) => line.startsWith("[Action][>]"))).toBe(true);
    expect(toCardDefinition(divining)).not.toHaveProperty("timing");
  });

  it("gives a card with no cost 0 Energy and leaves out an unprinted Might", () => {
    const rune = toCardDefinition(catalogCard("Fury Rune"));
    expect(rune).toMatchObject({ type: "rune", energyCost: 0, powerCost: [] });
    expect(rune).not.toHaveProperty("might");
  });

  it("converts every verified card in the catalog", async () => {
    const { getCardCatalog } = await import("@/lib/sim/cards");
    const verified = getCardCatalog().filter((card) => card.powerCostVerified);
    for (const card of verified) {
      const definition = toCardDefinition(card);
      expect(definition.powerCost).toHaveLength(card.powerCount);
    }
  });
});
