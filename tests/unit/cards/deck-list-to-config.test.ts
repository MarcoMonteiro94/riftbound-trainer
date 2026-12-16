import { describe, expect, it } from "vitest";
import { getCardCatalog, STARTER_DECKS, validateDeck } from "@/lib/sim/cards";
import { deckListToConfig } from "@/lib/sim/cards/deck-list-to-config";
import { createGame } from "@/lib/sim/engine";
import { UNSCRIPTED_CARD, unsupportedCatalogCard } from "./fixtures/unsupported-card";

const catalog = getCardCatalog();
const starter = STARTER_DECKS[0]!;
const annie = {
  ...starter,
  mainDeck: starter.mainDeck.filter(({ name }) => name !== starter.champion),
};

describe("deckListToConfig", () => {
  it("sets up a Duel with the saved cards and exact copy counts", () => {
    const { config, defs } = deckListToConfig(annie, catalog);
    const game = createGame({ seed: 4, mode: "duel", players: { p1: config, p2: config } }, defs);
    expect(config.champion).toBe("annie-fiery");
    expect(config.mainDeck).toHaveLength(39);
    expect(config.mainDeck.filter((id) => id === "pouty-poro")).toHaveLength(3);
    expect(game.players.p1.hand).toHaveLength(4);
    expect(defs["fury-rune"]?.abilities).toHaveLength(2);
  });
  it("reports the exact deck construction issues for an illegal list", () => {
    const list = { ...annie, mainDeck: [{ name: "Unknown Riftbound card", count: 1 }] };
    const issues = validateDeck(list, catalog);
    expect(issues.map(({ code }) => code)).toEqual(["unknown-card", "main-deck-size"]);
    expect(() => deckListToConfig(list, catalog)).toThrow(
      expect.objectContaining({ issues, message: issues.map(({ message }) => message).join(" ") }),
    );
  });

  it("counts copies without full rules support across the setup", () => {
    // Annie's whole setup is scripted (#101 to #105).
    expect(deckListToConfig(annie, catalog).unscriptedCount).toBe(0);
    // Garen's Vanguard Sergeant has no script, but it is a vanilla unit (no rules text).
    const garenDeck = STARTER_DECKS[1]!;
    const garen = {
      ...garenDeck,
      mainDeck: garenDeck.mainDeck.filter(({ name }) => name !== garenDeck.champion),
    };
    const { defs, unscriptedCount } = deckListToConfig(garen, catalog);
    expect(unscriptedCount).toBe(0);
    expect(defs["vanguard-sergeant"]).toMatchObject({ name: "Vanguard Sergeant", type: "unit" });
    expect(defs["vanguard-sergeant"]?.keywords).toBeUndefined();
    expect(defs["vanguard-sergeant"]?.abilities).toBeUndefined();
  });

  it("reports a card without a script and strips its keywords", () => {
    const withUnsupported = {
      ...annie,
      mainDeck: [...annie.mainDeck, { name: UNSCRIPTED_CARD, count: 2 }],
    };
    const { defs, unscriptedCount } = deckListToConfig(withUnsupported, [
      ...catalog,
      unsupportedCatalogCard(),
    ]);
    expect(unscriptedCount).toBe(2);
    expect(defs["unscripted-probe"]).toMatchObject({
      name: UNSCRIPTED_CARD,
      type: "gear",
    });
    expect(defs["unscripted-probe"]?.keywords).toBeUndefined();
  });
});
