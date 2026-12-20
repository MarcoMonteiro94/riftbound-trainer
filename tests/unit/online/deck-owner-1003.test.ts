import { describe, expect, it } from "vitest";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";
import { Matchmaker } from "@/server/online/matchmaker";

const starterList = (): DeckList => {
  const deck = STARTER_DECKS[0]!;
  return {
    legend: deck.legend,
    champion: deck.champion,
    mainDeck: deck.mainDeck.map(({ name, count }) => ({ name, count })),
    runes: deck.runes.map(({ name, count }) => ({ name, count })),
    battlefields: [...deck.battlefields],
  };
};

describe("online saved deck ownership (#1003)", () => {
  it("scopes queue deck validation by the verified account, never the client", async () => {
    const calls: Array<[string, string | undefined]> = [];
    const matchmaker = new Matchmaker({
      now: () => 1_000,
      deckOptions: {
        getSavedDeck: (id, ownerId) => {
          calls.push([id, ownerId]);
          return ownerId === "acct-a" && id === "deck-a"
            ? { name: "Owned deck", list: starterList() }
            : null;
        },
      },
    });

    const own = await matchmaker.enqueue({
      playerId: "p1",
      accountId: "acct-a",
      deck: { kind: "saved", id: "deck-a" },
    });
    expect(own.ticket.deck.summary.name).toBe("Owned deck");
    expect(calls).toEqual([["deck-a", "acct-a"]]);

    await expect(
      matchmaker.enqueue({
        playerId: "p2",
        accountId: "acct-b",
        deck: { kind: "saved", id: "deck-a" },
      }),
    ).rejects.toMatchObject({ code: "invalid_deck" });
    expect(calls).toEqual([
      ["deck-a", "acct-a"],
      ["deck-a", "acct-b"],
    ]);
  });
});
