import { describe, expect, it } from "vitest";
import {
  catalogDeckPool,
  catalogLegendNames,
  deckableLegendNames,
  randomDeckList,
  randomMatch,
} from "@/lib/sim/cards";
import { getCardCatalog } from "@/lib/sim/cards/catalog";
import { validateDeck } from "@/lib/sim/cards/deck-list";

describe("catalog decks (#602)", () => {
  it("builds deterministic legal decks with scripted, mixed cards", () => {
    const pool = catalogDeckPool(1, 20);
    expect(pool).toHaveLength(20);
    expect(new Set(pool.map((deck) => deck.legend)).size).toBe(20);
    const catalog = getCardCatalog();
    for (const deck of pool) {
      expect(validateDeck(deck.list, catalog), deck.legend).toEqual([]);
      expect(Object.keys(deck.defs).length).toBeGreaterThan(10);
      expect(deck.config.mainDeck).toHaveLength(39);
      expect(deck.config.runeDeck).toHaveLength(12);
      expect(deck.config.battlefields).toHaveLength(3);
      // Scripted real decks have a mix, not a stack of units only.
      const types = new Set(
        deck.list.mainDeck.map((entry) => catalog.find((card) => card.name === entry.name)!.type),
      );
      expect(types.has("unit")).toBe(true);
      expect(types.has("spell")).toBe(true);
    }
  });

  it("is seeded: the same seed repeats, another seed changes the decks", () => {
    const first = catalogDeckPool(7, 20);
    const second = catalogDeckPool(7, 20);
    const other = catalogDeckPool(8, 20);
    expect(second.map((deck) => deck.list)).toEqual(first.map((deck) => deck.list));
    expect(other.map((deck) => deck.list)).not.toEqual(first.map((deck) => deck.list));
    expect(randomDeckList(first[0]!.legend, () => 0.25)).toBeDefined();
  });

  it("covers 20+ real catalogue Legends and skips Legends without a scripted champion", () => {
    const legends = catalogLegendNames();
    const playable = deckableLegendNames();
    expect(legends.length).toBeGreaterThanOrEqual(20);
    expect(playable.length).toBeGreaterThanOrEqual(20);
    expect(playable).not.toContain("Singed - Mad Chemist");
    expect(catalogDeckPool(1)).toHaveLength(playable.length);
  });

  it("randomMatch builds both sides from the catalogue", () => {
    const match = randomMatch(["Rumble - Mechanized Menace", "Lux - Light of Demacia"], 1);
    expect(match.config.players.p1.mainDeck).toHaveLength(39);
    expect(match.config.players.p2.mainDeck).toHaveLength(39);
  });

  it("the default randomMatch mix (crowded-spells) includes spells in all 400 seeds (#1372)", () => {
    const legends = deckableLegendNames();
    const withoutSpells: number[] = [];
    for (let seed = 1; seed <= 400; seed++) {
      const first = legends[(seed - 1) % legends.length]!;
      let secondIndex = (seed * 7 + 3) % legends.length;
      if (secondIndex === (seed - 1) % legends.length)
        secondIndex = (secondIndex + 1) % legends.length;
      const { defs } = randomMatch([first, legends[secondIndex]!], seed);
      if (!Object.values(defs).some((def) => def.type === "spell")) withoutSpells.push(seed);
    }
    expect(withoutSpells).toEqual([]);
  });
});
