import { describe, expect, it } from "vitest";
import {
  cardRulesSupport,
  findCatalogCard,
  getCardCatalog,
  hasRulesScript,
  STARTER_DECKS,
  unsupportedCardCount,
  unsupportedCards,
} from "@/lib/sim/cards";
import { UNSCRIPTED_CARD, unsupportedCatalogCard } from "./fixtures/unsupported-card";

const annie = STARTER_DECKS[0]!;
const annieList = {
  ...annie,
  mainDeck: annie.mainDeck.filter(({ name }) => name !== annie.champion),
};

describe("rules support (#271)", () => {
  it("uses CARD_SCRIPTS and treats vanilla cards as supported", () => {
    expect(hasRulesScript("Incinerate")).toBe(true);
    expect(hasRulesScript("Unlicensed Armory")).toBe(true);
    expect(cardRulesSupport(findCatalogCard("Incinerate")!)).toBe(true);
    expect(cardRulesSupport(findCatalogCard("Unlicensed Armory")!)).toBe(true);
    const unsupported = unsupportedCatalogCard();
    expect(hasRulesScript(unsupported.name)).toBe(false);
    expect(cardRulesSupport(unsupported)).toBe(false);
    // Vanguard Sergeant has no rules text: in the starter deck, yet fully playable.
    expect(hasRulesScript("Vanguard Sergeant")).toBe(false);
    expect(cardRulesSupport(findCatalogCard("Vanguard Sergeant")!)).toBe(true);
  });

  it("reports no unsupported cards for either starter deck", () => {
    for (const deck of STARTER_DECKS) {
      const list = {
        ...deck,
        mainDeck: deck.mainDeck.filter(({ name }) => name !== deck.champion),
      };
      expect(unsupportedCards(list)).toEqual([]);
      expect(unsupportedCardCount(list)).toBe(0);
    }
  });

  it("lists unsupported main deck cards with copy counts and scope", () => {
    const catalog = [...getCardCatalog(), unsupportedCatalogCard()];
    const list = {
      ...annieList,
      mainDeck: [...annieList.mainDeck, { name: UNSCRIPTED_CARD, count: 2 }],
    };
    expect(unsupportedCards(list, catalog, "main")).toEqual([{ name: UNSCRIPTED_CARD, count: 2 }]);
    expect(unsupportedCardCount(list, catalog, "main")).toBe(2);
    // A rune or battlefield outside the main deck counts only in the full setup.
    const withBattlefield = {
      ...list,
      battlefields: [...list.battlefields, UNSCRIPTED_CARD],
    };
    expect(unsupportedCardCount(withBattlefield, catalog, "main")).toBe(2);
    expect(unsupportedCardCount(withBattlefield, catalog, "all")).toBe(3);
  });
});
