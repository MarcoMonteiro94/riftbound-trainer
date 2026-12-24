import { describe, expect, it } from "vitest";
import { STARTER_DECKS, applySideboard, type DeckList } from "@/lib/sim/cards";
import {
  changesOf,
  championChoices,
  chooseChampion,
  deckOf,
  draftCounts,
  draftDeltas,
  draftOf,
  draftProblem,
  draftResult,
  moveCard,
  sameDraft,
  swapCount,
  type SideboardDraft,
  type Zone,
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

/** Only the champion copy of "Annie - Fiery", and "Annie - Stubborn" waiting in the sideboard. */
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

const MAIN = annie.mainDeck.reduce((total, entry) => total + entry.count, 0) + 1;

const moves = (draft: SideboardDraft, ...all: readonly (readonly [string, Zone])[]) =>
  all.reduce((current, [name, from]) => moveCard(current, name, from), draft);

describe("sideboard draft: loose moves", () => {
  it("starts as the list: the champion has its own slot", () => {
    const draft = draftOf(list);
    expect(draft.champion).toBe("Annie - Fiery");
    expect(draft.main["Annie - Fiery"]).toBe(1);
    expect(draft.sideboard).toEqual({ Abandon: 2, Flash: 1 });
    expect(draftCounts(list, draft)).toEqual({
      main: MAIN,
      mainTarget: MAIN,
      sideboard: 3,
      sideboardTarget: 3,
    });
    expect(draftProblem(list, draft)).toBeNull();
    expect(swapCount(list, draft)).toBe(0);
  });

  it("moves one copy at a time, leaving the count wrong until it is made up", () => {
    const over = moveCard(draftOf(list), "Abandon", "sideboard");
    expect(draftCounts(list, over)).toMatchObject({ main: MAIN + 1, sideboard: 2 });
    expect(draftProblem(list, over)).toBe("Take 1 card out");
    expect(draftResult(list, over)).toEqual({ ok: false, reason: "Take 1 card out" });
    expect(draftProblem(list, moveCard(over, "Flash", "sideboard"))).toBe("Take 2 cards out");

    const under = moveCard(draftOf(list), "Gust", "main");
    expect(draftProblem(list, under)).toBe("Add 1 card");
    expect(draftProblem(list, moveCard(under, "Gust", "main"))).toBe("Add 2 cards");
  });

  it("changes nothing when there is no copy to move", () => {
    const draft = draftOf(list);
    expect(moveCard(draft, "Nope", "sideboard")).toBe(draft);
    expect(moveCard(draft, "Abandon", "main")).toBe(draft);
    const gone = moveCard(draft, "Flash", "sideboard");
    expect(moveCard(gone, "Flash", "sideboard")).toBe(gone);
  });

  it("derives the one-for-one swaps once the count is right", () => {
    const draft = moves(
      draftOf(list),
      ["Abandon", "sideboard"],
      ["Flash", "sideboard"],
      ["Pouty Poro", "main"],
      ["Gust", "main"],
    );
    expect(draftProblem(list, draft)).toBeNull();
    expect(swapCount(list, draft)).toBe(2);
    const changes = changesOf(list, draft);
    expect(changes).toEqual({
      swaps: [
        { out: "Gust", in: "Abandon" },
        { out: "Pouty Poro", in: "Flash" },
      ],
    });
    const applied = applySideboard(list, changes);
    if (!applied.ok) throw new Error(applied.reason);
    expect(draftResult(list, draft)).toEqual(applied);
    expect(sameDraft(draftOf(applied.list), draft)).toBe(true);
  });

  it("is back to no changes when every card goes back", () => {
    const draft = moves(draftOf(list), ["Abandon", "sideboard"], ["Abandon", "main"]);
    expect(sameDraft(draft, draftOf(list))).toBe(true);
    expect(changesOf(list, draft)).toEqual({ swaps: [] });
  });

  it("reports the difference from the list on each side", () => {
    const draft = moves(draftOf(list), ["Abandon", "sideboard"], ["Gust", "main"]);
    expect(draftDeltas(list, draft)).toEqual({
      main: { Abandon: 1, Gust: -1 },
      sideboard: { Abandon: -1, Gust: 1 },
    });
  });
});

describe("sideboard draft: Chosen Champion", () => {
  it("lists the champions of the deck that fit the Legend", () => {
    expect(championChoices(list)).toEqual(["Annie - Fiery", "Annie - Stubborn"]);
    expect(championChoices(stubbornOutside)).toEqual(["Annie - Fiery", "Annie - Stubborn"]);
  });

  it("names a champion from the Main Deck, with no swap", () => {
    const draft = chooseChampion(draftOf(list), "Annie - Stubborn");
    expect(draft.champion).toBe("Annie - Stubborn");
    expect(draft.main).toMatchObject({ "Annie - Fiery": 2, "Annie - Stubborn": 1 });
    expect(draftProblem(list, draft)).toBeNull();
    expect(swapCount(list, draft)).toBe(1);
    expect(changesOf(list, draft)).toEqual({ swaps: [], champion: "Annie - Stubborn" });
    expect(sameDraft(chooseChampion(draft, "Annie - Fiery"), draftOf(list))).toBe(true);
  });

  it("brings a champion from the sideboard in place of the current one", () => {
    const draft = chooseChampion(draftOf(stubbornOutside), "Annie - Stubborn");
    expect(draft.champion).toBe("Annie - Stubborn");
    expect(draft.sideboard).toMatchObject({ "Annie - Fiery": 1, "Annie - Stubborn": 0 });
    expect(draftProblem(stubbornOutside, draft)).toBeNull();
    expect(swapCount(stubbornOutside, draft)).toBe(1);
    expect(changesOf(stubbornOutside, draft)).toEqual({
      swaps: [{ out: "Annie - Fiery", in: "Annie - Stubborn" }],
      champion: "Annie - Stubborn",
    });
    expect(draftResult(stubbornOutside, draft).ok).toBe(true);
  });

  it("sends the champion and the other moves together", () => {
    const draft = moves(
      chooseChampion(draftOf(stubbornOutside), "Annie - Stubborn"),
      ["Flash", "sideboard"],
      ["Gust", "main"],
    );
    const result = draftResult(stubbornOutside, draft);
    if (!result.ok) throw new Error(result.reason);
    expect(sameDraft(draftOf(result.list), draft)).toBe(true);
  });

  it("changes nothing for a name with no copy to take, or the current champion", () => {
    const draft = draftOf(list);
    expect(chooseChampion(draft, "Nope")).toBe(draft);
    expect(chooseChampion(draft, "Annie - Fiery")).toBe(draft);
  });

  it("writes the deck with the chosen champion in its slot", () => {
    const draft = chooseChampion(draftOf(list), "Annie - Stubborn");
    expect(deckOf(list, draft)).toMatchObject({
      champion: "Annie - Stubborn",
      legend: list.legend,
      battlefields: list.battlefields,
    });
  });
});
