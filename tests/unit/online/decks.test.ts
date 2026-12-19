import { describe, expect, it } from "vitest";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";
import { createGame } from "@/lib/sim/engine";
import {
  DeckChoiceError,
  MAX_DECK_LIST_ENTRIES,
  publicDeckSummary,
  resolveDeckChoice,
  type GetSavedDeck,
} from "@/lib/sim/online";

function starterList(index = 0): DeckList {
  const deck = STARTER_DECKS[index]!;
  return {
    legend: deck.legend,
    champion: deck.champion,
    mainDeck: deck.mainDeck.map(({ name, count }) => ({ name, count })),
    runes: deck.runes.map(({ name, count }) => ({ name, count })),
    battlefields: [...deck.battlefields],
  };
}

describe("resolveDeckChoice", () => {
  it("resolves both starter decks into legal configs and public summaries", async () => {
    for (const deck of STARTER_DECKS) {
      const resolved = await resolveDeckChoice({
        kind: "starter",
        id: deck.id as "annie" | "garen",
      });
      expect(resolved.name).toBe(deck.name);
      expect(resolved.summary).toEqual({
        name: deck.name,
        legend: deck.legend,
        champion: deck.champion,
      });
      expect(resolved.list.legend).toBe(deck.legend);
      expect(resolved.list.mainDeck).toEqual(deck.mainDeck);
      expect(resolved.config.legend).toBeTruthy();
      expect(resolved.config.battlefields).toHaveLength(3);
      expect(Object.keys(resolved.defs).length).toBeGreaterThan(0);
      expect(resolved.unscriptedCount).toBeGreaterThanOrEqual(0);
    }
  });

  it("builds a playable match from the converted starter configs", async () => {
    const annie = await resolveDeckChoice({ kind: "starter", id: "annie" });
    const garen = await resolveDeckChoice({ kind: "starter", id: "garen" });
    const defs = { ...annie.defs, ...garen.defs };
    const state = createGame(
      {
        seed: 7,
        mode: "duel",
        players: { p1: annie.config, p2: garen.config },
      },
      defs,
    );
    expect(state.status.kind).toBe("setup");
    expect(state.turn.phase).toBe("mulligan");
  });

  it("accepts a list choice and names its public summary", async () => {
    const list = starterList();
    const resolved = await resolveDeckChoice({ kind: "list", list });
    expect(resolved.summary).toEqual(publicDeckSummary(list, "Custom deck"));
    expect(resolved.summary.name).toBe("Custom deck");
    expect(resolved.list).toEqual(list);

    const named = await resolveDeckChoice({ kind: "list", list }, { deckName: "My Annie" });
    expect(named.summary.name).toBe("My Annie");
  });

  it("rejects an illegal list with the deck issues", async () => {
    const list = starterList();
    const illegal: DeckList = { ...list, mainDeck: list.mainDeck.slice(0, 1) };
    await expect(resolveDeckChoice({ kind: "list", list: illegal })).rejects.toMatchObject({
      name: "DeckChoiceError",
      code: "invalid_deck",
    });
    try {
      await resolveDeckChoice({ kind: "list", list: illegal });
      expect.unreachable("expected invalid_deck");
    } catch (error) {
      expect(error).toBeInstanceOf(DeckChoiceError);
      const choiceError = error as DeckChoiceError;
      expect(choiceError.code).toBe("invalid_deck");
      expect(choiceError.issues.map((issue) => issue.code)).toContain("main-deck-size");
      expect(choiceError.message).toMatch(/Main Deck/);
    }
  });

  it("rejects a malformed list shape as invalid_deck", async () => {
    const list = starterList();
    await expect(
      resolveDeckChoice({
        kind: "list",
        list: { ...list, legend: 42 } as unknown as DeckList,
      }),
    ).rejects.toMatchObject({ code: "invalid_deck" });
  });

  it("needs a saved-deck lookup for saved choices and forwards the owner", async () => {
    const list = starterList(1);
    await expect(resolveDeckChoice({ kind: "saved", id: "deck-1" })).rejects.toMatchObject({
      code: "invalid_deck",
      message: "Saved decks need the database",
    });

    const calls: Array<[string, string | undefined]> = [];
    const getSavedDeck: GetSavedDeck = (id, ownerId) => {
      calls.push([id, ownerId]);
      return { name: "Saved Garen", list };
    };
    const resolved = await resolveDeckChoice(
      { kind: "saved", id: "deck-1" },
      { getSavedDeck, ownerId: "user-1" },
    );
    expect(calls).toEqual([["deck-1", "user-1"]]);
    expect(resolved.name).toBe("Saved Garen");
    expect(resolved.summary).toEqual({
      name: "Saved Garen",
      legend: list.legend,
      champion: list.champion,
    });

    await expect(
      resolveDeckChoice({ kind: "saved", id: "missing" }, { getSavedDeck: () => null }),
    ).rejects.toMatchObject({ code: "invalid_deck" });
  });

  it("rejects a list above the wire limits before Zod parse", async () => {
    const list = starterList();
    const huge = {
      ...list,
      mainDeck: Array.from({ length: MAX_DECK_LIST_ENTRIES + 1 }, () => ({
        name: "Gust",
        count: 1,
      })),
    };
    await expect(resolveDeckChoice({ kind: "list", list: huge })).rejects.toMatchObject({
      code: "invalid_deck",
      message: expect.stringMatching(/too many entries/),
    });
    await expect(
      resolveDeckChoice({
        kind: "list",
        list: { ...list, mainDeck: [{ name: "Gust", count: 100 }] },
      }),
    ).rejects.toMatchObject({ code: "invalid_deck", message: expect.stringMatching(/count/) });
  });

  it("reports unscripted copies in the resolved audit count", async () => {
    const resolved = await resolveDeckChoice({ kind: "starter", id: "annie" });
    expect(Number.isInteger(resolved.unscriptedCount)).toBe(true);
    expect(resolved.unscriptedCount).toBeGreaterThanOrEqual(0);
  });
});
