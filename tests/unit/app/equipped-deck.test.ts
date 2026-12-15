import { describe, expect, it } from "vitest";
import {
  DEFAULT_EQUIPPED_DECK,
  EQUIPPED_DECK_STORAGE_KEY,
  normalizeEquippedDeck,
  opponentDeckFor,
  playPracticeHref,
} from "@/app/play/equipped-deck";
import { playStarterDecks, savedPlayDeck } from "@/app/play/play-decks";
import { STARTER_DECKS } from "@/lib/sim/cards";

describe("equipped deck", () => {
  it("keeps a stored deck that is still available and falls back to Annie", () => {
    expect(EQUIPPED_DECK_STORAGE_KEY).toBe("riftbound.play.equippedDeck");
    expect(normalizeEquippedDeck("garen", ["annie", "garen"])).toBe("garen");
    expect(normalizeEquippedDeck("deleted", ["annie", "garen"])).toBe(DEFAULT_EQUIPPED_DECK);
    expect(normalizeEquippedDeck(null, ["annie", "garen"])).toBe("annie");
  });

  it("falls back to the first available deck when Annie is missing", () => {
    expect(normalizeEquippedDeck(null, ["garen"])).toBe("garen");
  });

  it("picks the other starter as the opponent, or Garen for a saved deck", () => {
    expect(opponentDeckFor("annie")).toBe("garen");
    expect(opponentDeckFor("garen")).toBe("annie");
    expect(opponentDeckFor("saved-deck-id")).toBe("garen");
  });

  it("builds explicit practice links for bot and hot-seat with the equipped deck", () => {
    const bot = new URL(
      playPracticeHref({ seed: 7, opponent: "bot", equippedId: "annie" }),
      "http://x",
    );
    expect(bot.pathname).toBe("/practice");
    expect(bot.searchParams.get("seed")).toBe("7");
    expect(bot.searchParams.get("vs")).toBe("bot");
    expect(bot.searchParams.get("p1")).toBe("annie");

    const hotseat = new URL(
      playPracticeHref({ seed: 7, opponent: "hotseat", equippedId: "garen" }),
      "http://x",
    );
    expect(hotseat.searchParams.get("vs")).toBe("hotseat");
    expect(hotseat.searchParams.get("p1")).toBe("garen");
    expect(hotseat.searchParams.get("p2")).toBe("annie");
  });

  it("can start a specific starter deck against the other starter", () => {
    const url = new URL(
      playPracticeHref({ seed: 2, opponent: "bot", equippedId: "annie", p1: "garen" }),
      "http://x",
    );
    expect(url.searchParams.get("p1")).toBe("garen");
    expect(url.searchParams.get("p2")).toBe("annie");
    expect(url.searchParams.get("vs")).toBe("bot");
  });
});

describe("PlayHub deck views", () => {
  it("shows the real starter names and their real 40 / 12 / 3 counts", () => {
    const decks = playStarterDecks();
    expect(decks.map((deck) => deck.name)).toEqual(STARTER_DECKS.map((deck) => deck.name));
    for (const deck of decks) {
      expect(deck.mainCount).toBe(40);
      expect(deck.runeCount).toBe(12);
      expect(deck.battlefieldCount).toBe(3);
      expect(deck.domains.length).toBeGreaterThan(0);
    }
  });

  it("counts a saved deck's champion in the Main Deck and links to its editor", () => {
    const annie = STARTER_DECKS[0]!;
    const view = savedPlayDeck({
      id: "deck-1",
      name: "My Annie",
      legend: annie.legend,
      champion: annie.champion,
      list: { ...annie, mainDeck: annie.mainDeck.filter((e) => e.name !== annie.champion) },
      unscriptedCount: 0,
    });
    expect(view.kind).toBe("saved");
    expect(view.mainCount).toBe(40);
    expect(view.editHref).toBe("/decks/deck-1");
  });
});
