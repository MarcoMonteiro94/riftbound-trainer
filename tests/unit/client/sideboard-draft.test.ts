import { describe, expect, it } from "vitest";
import { STARTER_DECKS, applySideboard, type DeckList } from "@/lib/sim/cards";
import {
  EMPTY_SIDEBOARD_DRAFT,
  addSwap,
  cardsLeft,
  championChoices,
  changesOf,
  draftChampion,
  draftFrom,
  draftResult,
  setChampion,
  undoSwap,
  type DraftOutcome,
  type SideboardDraft,
} from "@/lib/sim/client/sideboard-draft";

const annie = STARTER_DECKS[0]!;

/** Annie starter: champion "Annie - Fiery" (1 more in the Main Deck) and 2 "Annie - Stubborn". */
const list: DeckList = {
  ...annie,
  sideboard: [
    { name: "Abandon", count: 2 },
    { name: "Flash", count: 1 },
  ],
};

/** Only the champion copy of "Annie - Fiery" and "Annie - Stubborn" waiting in the sideboard. */
const stubbornOutside: DeckList = {
  ...annie,
  mainDeck: annie.mainDeck
    .filter((entry) => entry.name !== "Annie - Stubborn" && entry.name !== "Annie - Fiery")
    .concat([{ name: "Abandon", count: 3 }]),
  sideboard: [
    { name: "Annie - Stubborn", count: 1 },
    { name: "Flash", count: 1 },
  ],
};

function expectDraft(outcome: DraftOutcome): SideboardDraft {
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.draft;
}

const swap = (draft: SideboardDraft, out: string, incoming: string, base = list) =>
  expectDraft(addSwap(base, draft, out, incoming));

describe("sideboard draft: swaps", () => {
  it("adds one card in for one card out and keeps the deck legal", () => {
    const draft = swap(EMPTY_SIDEBOARD_DRAFT, "Pouty Poro", "Abandon");
    expect(draft.swaps).toEqual([{ out: "Pouty Poro", in: "Abandon" }]);
    expect(changesOf(list, draft)).toEqual({ swaps: [{ out: "Pouty Poro", in: "Abandon" }] });
    expect(draftResult(list, draft).ok).toBe(true);
    expect(EMPTY_SIDEBOARD_DRAFT.swaps).toEqual([]);
  });

  it("counts the copies left on both sides, without the Chosen Champion", () => {
    expect(cardsLeft(list, EMPTY_SIDEBOARD_DRAFT).main["Annie - Fiery"]).toBe(1);
    const draft = swap(swap(EMPTY_SIDEBOARD_DRAFT, "Pouty Poro", "Abandon"), "Gust", "Abandon");
    const left = cardsLeft(list, draft);
    expect(left.main["Pouty Poro"]).toBe(2);
    expect(left.main["Gust"]).toBe(2);
    expect(left.sideboard["Abandon"]).toBe(0);
    expect(left.sideboard["Flash"]).toBe(1);
  });

  it("refuses more copies than there are, on either side", () => {
    const draft = swap(EMPTY_SIDEBOARD_DRAFT, "Pouty Poro", "Flash");
    expect(addSwap(list, draft, "Gust", "Flash")).toEqual({
      ok: false,
      reason: "Can't swap in Flash: it is not in the Sideboard.",
    });
    expect(addSwap(list, draft, "Nope", "Abandon")).toEqual({
      ok: false,
      reason: "Can't swap out Nope: it is not in the Main Deck.",
    });
  });

  it("does not chain a swap on a card that only just came in", () => {
    const draft = swap(EMPTY_SIDEBOARD_DRAFT, "Pouty Poro", "Abandon");
    expect(addSwap(list, draft, "Abandon", "Flash").ok).toBe(false);
  });

  it("refuses taking out the Chosen Champion with a plain swap", () => {
    expect(addSwap(stubbornOutside, EMPTY_SIDEBOARD_DRAFT, "Annie - Fiery", "Flash")).toEqual({
      ok: false,
      reason: "The Chosen Champion left the Main Deck: choose another Chosen Champion.",
    });
  });

  it("undoes any swap and leaves the others", () => {
    const draft = swap(swap(EMPTY_SIDEBOARD_DRAFT, "Pouty Poro", "Abandon"), "Gust", "Flash");
    expect(undoSwap(list, draft, 0).swaps).toEqual([{ out: "Gust", in: "Flash" }]);
    expect(undoSwap(list, draft, 5)).toBe(draft);
  });
});

describe("sideboard draft: Chosen Champion", () => {
  it("names a champion already in the Main Deck, with no swap", () => {
    const draft = expectDraft(setChampion(list, EMPTY_SIDEBOARD_DRAFT, "Annie - Stubborn"));
    expect(draft.swaps).toEqual([]);
    expect(draftChampion(list, draft)).toBe("Annie - Stubborn");
    expect(changesOf(list, draft)).toEqual({ swaps: [], champion: "Annie - Stubborn" });
    // The old champion copy is now a plain Main Deck card.
    expect(cardsLeft(list, draft).main["Annie - Fiery"]).toBe(2);
  });

  it("goes back to the usual champion", () => {
    const other = expectDraft(setChampion(list, EMPTY_SIDEBOARD_DRAFT, "Annie - Stubborn"));
    const back = expectDraft(setChampion(list, other, "Annie - Fiery"));
    expect(back).toEqual(EMPTY_SIDEBOARD_DRAFT);
  });

  it("brings a champion from the sideboard in place of the current one", () => {
    const draft = expectDraft(
      setChampion(stubbornOutside, EMPTY_SIDEBOARD_DRAFT, "Annie - Stubborn"),
    );
    expect(draft.swaps).toEqual([{ out: "Annie - Fiery", in: "Annie - Stubborn", champion: true }]);
    expect(draftChampion(stubbornOutside, draft)).toBe("Annie - Stubborn");
    expect(changesOf(stubbornOutside, draft)).toEqual({
      swaps: [{ out: "Annie - Fiery", in: "Annie - Stubborn" }],
      champion: "Annie - Stubborn",
    });
    expect(draftResult(stubbornOutside, draft).ok).toBe(true);
    expect(undoSwap(stubbornOutside, draft, 0)).toEqual(EMPTY_SIDEBOARD_DRAFT);
  });

  it("can name a champion that a plain swap brought in, and drops it with that swap", () => {
    const brought = swap(EMPTY_SIDEBOARD_DRAFT, "Gust", "Annie - Stubborn", stubbornOutside);
    const named = expectDraft(setChampion(stubbornOutside, brought, "Annie - Stubborn"));
    expect(named.swaps).toEqual(brought.swaps);
    expect(named.champion).toBe("Annie - Stubborn");
    expect(undoSwap(stubbornOutside, named, 0)).toEqual(EMPTY_SIDEBOARD_DRAFT);
  });

  it("refuses a card that cannot be the Chosen Champion", () => {
    expect(setChampion(list, EMPTY_SIDEBOARD_DRAFT, "Tibbers").ok).toBe(false);
    expect(setChampion(list, EMPTY_SIDEBOARD_DRAFT, "Nope")).toEqual({
      ok: false,
      reason: "Nope is not in the Main Deck, so it cannot be the Chosen Champion.",
    });
  });

  it("lists the champions the player can choose", () => {
    expect(championChoices(list, EMPTY_SIDEBOARD_DRAFT)).toEqual([
      "Annie - Fiery",
      "Annie - Stubborn",
    ]);
    expect(championChoices(stubbornOutside, EMPTY_SIDEBOARD_DRAFT)).toEqual([
      "Annie - Fiery",
      "Annie - Stubborn",
    ]);
  });

  it("reports a draft left without a champion after an undo, instead of hiding it", () => {
    // Stubborn comes in and becomes the champion, then the old one is swapped out.
    let draft = swap(EMPTY_SIDEBOARD_DRAFT, "Gust", "Annie - Stubborn", stubbornOutside);
    draft = expectDraft(setChampion(stubbornOutside, draft, "Annie - Stubborn"));
    draft = swap(draft, "Annie - Fiery", "Flash", stubbornOutside);
    const after = undoSwap(stubbornOutside, draft, 0);
    expect(after.champion).toBeUndefined();
    expect(draftResult(stubbornOutside, after)).toEqual({
      ok: false,
      reason: "The Chosen Champion left the Main Deck: choose another Chosen Champion.",
    });
  });
});

describe("sideboard draft: rebuilt from a list already sent", () => {
  it.each([
    [
      "swaps",
      list,
      [
        ["Pouty Poro", "Abandon"],
        ["Gust", "Flash"],
      ],
      undefined,
    ],
    ["a new champion from the Main Deck", list, [], "Annie - Stubborn"],
    ["a new champion from the sideboard", stubbornOutside, [["Gust", "Flash"]], "Annie - Stubborn"],
  ] as const)("finds the changes: %s", (_, base, pairs, champion) => {
    let draft: SideboardDraft = EMPTY_SIDEBOARD_DRAFT;
    for (const [out, incoming] of pairs) draft = swap(draft, out, incoming, base);
    if (champion) draft = expectDraft(setChampion(base, draft, champion));
    const sent = draftResult(base, draft);
    if (!sent.ok) throw new Error(sent.reason);

    const rebuilt = draftFrom(base, sent.list);
    expect(applySideboard(base, changesOf(base, rebuilt))).toEqual(sent);
  });

  it("is empty when nothing changed", () => {
    expect(draftFrom(list, list)).toEqual(EMPTY_SIDEBOARD_DRAFT);
  });
});
