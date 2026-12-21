import { describe, expect, it } from "vitest";
import {
  CARD_OVERRIDES,
  CardCatalogError,
  findCatalogCard,
  toCardDefinition,
  type CardOverrides,
  type CatalogCard,
} from "@/lib/sim/cards";
import { cardInstanceId, timingOf, type GameState } from "@/lib/sim/engine";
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
  imageUrl: null,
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
    expect(toCardDefinition(jinx, NO_OVERRIDES, {})).toEqual({
      id: "jinx-rebel",
      name: "Jinx - Rebel",
      type: "unit",
      supertype: "champion",
      domains: ["chaos"],
      energyCost: 5,
      powerCost: ["chaos"],
      might: 5,
      tags: ["Jinx", "Zaun"],
    });
  });

  it("keeps the printed Unit-Gear flag and printed Might on a Gear", () => {
    expect(toCardDefinition(catalogCard("Patched Porobot"), NO_OVERRIDES)).toMatchObject({
      type: "gear",
      unitGear: true,
      might: 2,
    });
  });

  it("reads each Power symbol of a multi-domain card with no override as [C] (135.2.e.6.c)", () => {
    expect(toCardDefinition(multiDomain, NO_OVERRIDES).powerCost).toEqual(["C", "C"]);
    const daisy = catalogCard("Daisy!");
    expect(daisy.powerCostVerified).toBe(false);
    expect(toCardDefinition(daisy, NO_OVERRIDES)).toMatchObject({
      domains: ["calm", "order"],
      energyCost: 9,
      powerCost: ["C", "C"],
    });
    expect(toCardDefinition(catalogCard("Defiant Dance")).powerCost).toEqual(["C"]);
    expect(toCardDefinition(catalogCard("Icathian Rain")).powerCost).toEqual(["C", "C", "C"]);
  });

  it("rejects a card without a domain that prints Power and has no override", () => {
    const colorless: CatalogCard = { ...multiDomain, name: "Test Colorless", domains: [] };
    expect(() => toCardDefinition(colorless, NO_OVERRIDES)).toThrow(CardCatalogError);
    expect(() => toCardDefinition(colorless, NO_OVERRIDES)).toThrow(/"Test Colorless"/);
  });

  it("reads the Power cost of a multi-domain card from the override", () => {
    const overrides: CardOverrides = {
      ...NO_OVERRIDES,
      powerCost: { "Test Multi": ["order", "fury"] },
    };
    expect(toCardDefinition(multiDomain, overrides).powerCost).toEqual(["order", "fury"]);
    const mixed: CardOverrides = { ...NO_OVERRIDES, powerCost: { "Test Multi": ["fury", "C"] } };
    expect(toCardDefinition(multiDomain, mixed).powerCost).toEqual(["fury", "C"]);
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

  it("keeps a printed [Action], [Reaction] or [Quick-Draw] as a keyword, read by timingOf", () => {
    const timing = (name: string) => {
      const def = toCardDefinition(catalogCard(name));
      const state = {
        cards: { x: { id: "x", defId: def.id } },
        effects: [],
      } as unknown as GameState;
      return timingOf(state, { [def.id]: def }, cardInstanceId("x"));
    };
    expect(toCardDefinition(catalogCard("Acceptable Losses")).keywords).toEqual([{ id: "action" }]);
    expect(timing("Acceptable Losses")).toBe("action");
    expect(timing("Janna - Savior")).toBe("reaction");
    expect(toCardDefinition(catalogCard("Jinx - Rebel"))).not.toHaveProperty("keywords");
    expect(toCardDefinition(catalogCard("Cloth Armor"), NO_OVERRIDES, {}).keywords).toEqual([
      { id: "quickDraw" },
    ]);
    expect(timing("Cloth Armor")).toBe("reaction"); // Quick-Draw, 819.1.b
    const divining = catalogCard("Divining Shells");
    expect(divining.rulesText.some((line) => line.startsWith("[Action][>]"))).toBe(true);
    expect(timing("Divining Shells")).toBe("normal");
  });

  it("gives a card with no cost 0 Energy and leaves out an unprinted Might", () => {
    const rune = toCardDefinition(catalogCard("Fury Rune"));
    expect(rune).toMatchObject({ type: "rune", energyCost: 0, powerCost: [] });
    expect(rune).not.toHaveProperty("might");
  });

  it("converts every card in the catalog, with one Power symbol per printed symbol", async () => {
    const { getCardCatalog } = await import("@/lib/sim/cards");
    const catalog = getCardCatalog();
    for (const card of catalog) {
      const definition = toCardDefinition(card);
      expect(definition.powerCost, card.name).toHaveLength(card.powerCount);
    }
    const multi = catalog.filter((card) => !card.powerCostVerified);
    expect(multi).toHaveLength(51);
    for (const card of multi) {
      const symbols = toCardDefinition(card).powerCost;
      const override = CARD_OVERRIDES.powerCost[card.name];
      if (override !== undefined) expect(symbols, card.name).toEqual(override);
      else
        expect(
          symbols.every((symbol) => symbol === "C"),
          card.name,
        ).toBe(true);
    }
    // Neeko - Blending In is Neutral and prints the universal Power symbol [A].
    expect(toCardDefinition(catalogCard("Neeko - Blending In")).powerCost).toEqual(["A"]);
  });
});
