import { describe, expect, it } from "vitest";
import { getCardCatalog, STARTER_DECKS, validateDeck } from "@/lib/sim/cards";
import { deckListToConfig } from "@/lib/sim/cards/deck-list-to-config";
import { createGame } from "@/lib/sim/engine";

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

  it("counts copies without scripts across the setup and leaves them without rules text", () => {
    const { defs, unscriptedCount } = deckListToConfig(annie, catalog);
    // Annie - Fiery (#103), the #102 lot (14 copies), Pouty Poro, Sneaky Deckhand and Sai Scout
    // (#104, 9 copies) and the 3 battlefields (#105) have scripts.
    expect(unscriptedCount).toBe(17);
    expect(defs["gust"]).toMatchObject({ name: "Gust", type: "spell" });
    expect(defs["gust"]?.keywords).toBeUndefined();
    expect(defs["gust"]?.effect).toBeUndefined();
  });
});
