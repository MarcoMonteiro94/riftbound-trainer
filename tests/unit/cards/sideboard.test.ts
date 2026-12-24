import { describe, expect, it } from "vitest";
import {
  STARTER_DECKS,
  TOURNAMENT_DECKS,
  applySideboard,
  cardIdOf,
  deckListSchema,
  deckListToConfig,
  getCardCatalog,
  validateDeck,
  type DeckList,
} from "@/lib/sim/cards";
import { forbidNetwork } from "./no-network";

forbidNetwork();

const catalog = getCardCatalog();
const annie = STARTER_DECKS[0]!;
const sett = TOURNAMENT_DECKS.find((deck) => deck.legend === "Sett - The Boss")!;

const copyEntries = (entries: DeckList["mainDeck"]) => entries.map((entry) => ({ ...entry }));

/** Annie starter (legal list) plus two valid sideboard cards. */
function annieWithSideboard(
  sideboard: DeckList["sideboard"] = [
    { name: "Flash", count: 1 },
    { name: "Annie - Stubborn", count: 1 },
  ],
): DeckList {
  return {
    legend: annie.legend,
    champion: annie.champion,
    mainDeck: copyEntries(annie.mainDeck),
    runes: copyEntries(annie.runes),
    battlefields: [...annie.battlefields],
    sideboard,
  };
}

/** Annie list without Annie - Stubborn in the Main Deck (replaced by 2 Abandon). */
function annieWithoutStubborn(): DeckList {
  return {
    ...annieWithSideboard([
      { name: "Annie - Stubborn", count: 1 },
      { name: "Flash", count: 1 },
    ]),
    mainDeck: annie.mainDeck
      .filter((entry) => entry.name !== "Annie - Stubborn")
      .concat([{ name: "Abandon", count: 2 }])
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
  };
}

const countOf = (entries: DeckList["mainDeck"] | undefined, name: string) =>
  (entries ?? []).find((entry) => entry.name === name)?.count ?? 0;

const total = (entries: readonly { count: number }[] | undefined) =>
  (entries ?? []).reduce((sum, entry) => sum + entry.count, 0);

describe("applySideboard: legal changes", () => {
  it("keeps the list unchanged with no swaps", () => {
    const list = annieWithSideboard();
    expect(validateDeck(list, catalog)).toEqual([]);
    const result = applySideboard(list, []);
    if (!result.ok) throw new Error(result.reason);
    expect(result.list).toEqual(list);
  });

  it("swaps one card out of the Main Deck for one from the sideboard", () => {
    const list = annieWithSideboard();
    const beforeMain = total(list.mainDeck) + 1;
    const result = applySideboard(list, [{ out: "Pouty Poro", in: "Flash" }]);
    if (!result.ok) throw new Error(result.reason);
    const next = result.list;

    expect(countOf(next.mainDeck, "Pouty Poro")).toBe(2);
    expect(countOf(next.mainDeck, "Flash")).toBe(3);
    expect(next.sideboard).toEqual([
      { name: "Annie - Stubborn", count: 1 },
      { name: "Pouty Poro", count: 1 },
    ]);
    expect(total(next.mainDeck) + 1).toBe(beforeMain);
    expect(total(next.sideboard)).toBe(2);
    expect(next.legend).toBe(list.legend);
    expect(next.champion).toBe(list.champion);
    expect(next.runes).toEqual(list.runes);
    expect(next.battlefields).toEqual(list.battlefields);
    expect(validateDeck(next, catalog)).toEqual([]);
    // The original list is untouched.
    expect(countOf(list.mainDeck, "Pouty Poro")).toBe(3);
    expect(countOf(list.sideboard, "Flash")).toBe(1);
  });

  it("applies several swaps in order, keeping entries sorted by name", () => {
    const list = annieWithSideboard();
    const result = applySideboard(list, [
      { out: "Pouty Poro", in: "Flash" },
      { out: "Gust", in: "Annie - Stubborn" },
    ]);
    if (!result.ok) throw new Error(result.reason);
    const next = result.list;
    expect(countOf(next.mainDeck, "Pouty Poro")).toBe(2);
    expect(countOf(next.mainDeck, "Flash")).toBe(3);
    expect(countOf(next.mainDeck, "Gust")).toBe(2);
    expect(countOf(next.mainDeck, "Annie - Stubborn")).toBe(3);
    expect(next.sideboard).toEqual([
      { name: "Gust", count: 1 },
      { name: "Pouty Poro", count: 1 },
    ]);
    expect(next.mainDeck.map((entry) => entry.name)).toEqual(
      [...next.mainDeck.map((entry) => entry.name)].sort(),
    );
    expect(total(next.mainDeck) + 1).toBe(41);
    expect(validateDeck(next, catalog)).toEqual([]);
  });

  it("accepts a SideboardChanges object as well as a plain swap list", () => {
    const list = annieWithSideboard();
    const viaArray = applySideboard(list, [{ out: "Pouty Poro", in: "Flash" }]);
    const viaObject = applySideboard(list, { swaps: [{ out: "Pouty Poro", in: "Flash" }] });
    expect(viaObject).toEqual(viaArray);
  });

  it("omits the sideboard field when the input has none", () => {
    const { sideboard: _drop, ...withoutSideboard } = annieWithSideboard() as DeckList;
    const result = applySideboard(withoutSideboard, []);
    if (!result.ok) throw new Error(result.reason);
    expect(result.list).not.toHaveProperty("sideboard");
  });

  it("never uses a sideboard card on the first game", () => {
    const list = annieWithSideboard();
    expect(list.sideboard?.some((entry) => entry.name === "Annie - Stubborn")).toBe(true);
    const withSide = deckListToConfig(list, catalog);
    const withoutSide = deckListToConfig(annie, catalog);
    expect(withSide.config).toEqual(withoutSide.config);
    expect(withSide.config.mainDeck).not.toContain(cardIdOf("Abandon"));
  });
});

describe("applySideboard: Chosen Champion change", () => {
  it("changes the Chosen Champion to another champion that fits the Legend in the Main Deck", () => {
    const list = annieWithSideboard();
    const result = applySideboard(list, { champion: "Annie - Stubborn" });
    if (!result.ok) throw new Error(result.reason);
    const next = result.list;
    expect(next.champion).toBe("Annie - Stubborn");
    expect(countOf(next.mainDeck, "Annie - Stubborn")).toBe(1);
    expect(countOf(next.mainDeck, "Annie - Fiery")).toBe(2);
    expect(total(next.mainDeck) + 1).toBe(41);
    expect(validateDeck(next, catalog)).toEqual([]);
  });

  it("changes the Chosen Champion to a champion swapped in from the sideboard", () => {
    const list = annieWithoutStubborn();
    expect(validateDeck(list, catalog)).toEqual([]);
    const result = applySideboard(list, {
      swaps: [{ out: "Abandon", in: "Annie - Stubborn" }],
      champion: "Annie - Stubborn",
    });
    if (!result.ok) throw new Error(result.reason);
    const next = result.list;
    expect(next.champion).toBe("Annie - Stubborn");
    expect(countOf(next.mainDeck, "Annie - Stubborn")).toBe(0);
    expect(countOf(next.mainDeck, "Annie - Fiery")).toBe(2);
    expect(countOf(next.mainDeck, "Abandon")).toBe(1);
    expect(next.sideboard).toEqual([
      { name: "Abandon", count: 1 },
      { name: "Flash", count: 1 },
    ]);
    expect(total(next.mainDeck) + 1).toBe(41);
    expect(validateDeck(next, catalog)).toEqual([]);
  });

  it("refuses a champion chosen from the sideboard without swapping it in first", () => {
    const result = applySideboard(annieWithoutStubborn(), { champion: "Annie - Stubborn" });
    expect(result).toEqual({
      ok: false,
      reason: "Annie - Stubborn is in the Sideboard: swap it into the Main Deck first.",
    });
  });

  it("refuses a champion that does not fit the Legend", () => {
    const result = applySideboard(annieWithSideboard(), { champion: "Sett - Kingpin" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/champion/i);
  });

  it("refuses a card that is not a champion unit", () => {
    const result = applySideboard(annieWithSideboard(), { champion: "Tibbers" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toMatch(/not a champion unit/i);
  });

  it("refuses swapping the Chosen Champion out without choosing another", () => {
    expect(sett.champion).toBe("Sett - Kingpin");
    expect(countOf(sett.mainDeck, sett.champion)).toBe(0);
    const withSide = { ...sett, sideboard: [{ name: "Repulse", count: 2 }] };
    const result = applySideboard(withSide, [{ out: sett.champion, in: "Repulse" }]);
    expect(result).toEqual({
      ok: false,
      reason: "The Chosen Champion left the Main Deck: choose another Chosen Champion.",
    });
  });
});

describe("applySideboard: refusals", () => {
  it("refuses a card that is not in the Main Deck", () => {
    const result = applySideboard(annieWithSideboard(), [{ out: "Nope", in: "Flash" }]);
    expect(result).toEqual({
      ok: false,
      reason: "Can't swap out Nope: it is not in the Main Deck.",
    });
  });

  it("refuses a card that is not in the sideboard", () => {
    const result = applySideboard(annieWithSideboard(), [{ out: "Pouty Poro", in: "Incinerate" }]);
    expect(result).toEqual({
      ok: false,
      reason: "Can't swap in Incinerate: it is not in the Sideboard.",
    });
  });

  it("refuses swapping a card for itself", () => {
    const result = applySideboard(annieWithSideboard([{ name: "Pouty Poro", count: 1 }]), [
      { out: "Pouty Poro", in: "Pouty Poro" },
    ]);
    expect(result).toEqual({
      ok: false,
      reason: "Can't swap Pouty Poro for itself: a sideboard exchange needs two cards.",
    });
  });

  it("refuses swapping out more copies than the Main Deck has", () => {
    const list = annieWithSideboard([{ name: "Flash", count: 3 }]);
    const result = applySideboard(list, [
      { out: "Pouty Poro", in: "Flash" },
      { out: "Pouty Poro", in: "Flash" },
      { out: "Pouty Poro", in: "Flash" },
      { out: "Pouty Poro", in: "Flash" },
    ]);
    expect(result).toEqual({
      ok: false,
      reason: "Can't swap out Pouty Poro: it is not in the Main Deck.",
    });
  });

  it("refuses swapping in more copies than the sideboard has", () => {
    const result = applySideboard(annieWithSideboard(), [
      { out: "Pouty Poro", in: "Flash" },
      { out: "Gust", in: "Flash" },
    ]);
    expect(result).toEqual({
      ok: false,
      reason: "Can't swap in Flash: it is not in the Sideboard.",
    });
  });

  it("refuses a next list that breaks deck construction rules", () => {
    const list = annieWithSideboard();
    const short = {
      ...list,
      mainDeck: list.mainDeck.map((entry) =>
        entry.name === "Gust" ? { ...entry, count: entry.count - 2 } : entry,
      ),
    };
    const result = applySideboard(short, [{ out: "Pouty Poro", in: "Flash" }]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toContain("minimum is 40");
  });

  it("is deterministic and accepts the parsed schema output", () => {
    const list = deckListSchema.parse(annieWithSideboard());
    expect(applySideboard(list, [{ out: "Pouty Poro", in: "Flash" }])).toEqual(
      applySideboard(list, [{ out: "Pouty Poro", in: "Flash" }]),
    );
  });
});
