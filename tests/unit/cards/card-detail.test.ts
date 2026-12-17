import { describe, expect, it } from "vitest";
import {
  EMPTY_FILTERS,
  cardSlug,
  findCardBySlug,
  getCardCatalog,
  groupLibraryEntries,
  libraryPage,
  printFacts,
  printNumber,
  tokenFamily,
  tokenVariants,
} from "@/lib/sim/cards";

const catalog = getCardCatalog();

describe("cardSlug", () => {
  it("lowercases and hyphenates", () => {
    expect(cardSlug("Akali - Deadly Weapon")).toBe("akali-deadly-weapon");
    expect(cardSlug("Bird // Bomb")).toBe("bird-bomb");
    expect(cardSlug("Kai'Sa, Daughter of the Void")).toBe("kai-sa-daughter-of-the-void");
  });

  it("is unique across the whole catalog and finds every card back", () => {
    const slugs = new Set(catalog.map((card) => cardSlug(card.name)));
    expect(slugs.size).toBe(catalog.length);
    for (const card of catalog) expect(findCardBySlug(catalog, cardSlug(card.name))).toBe(card);
  });

  it("returns undefined for an unknown slug", () => {
    expect(findCardBySlug(catalog, "no-such-card")).toBeUndefined();
  });
});

describe("token variants", () => {
  const bird = catalog.find((c) => c.name === "Bird")!;

  it("puts Bird, Bird // Bomb, // Buff and // Recruit in one family", () => {
    expect(tokenFamily(bird)).toBe("Bird");
    expect(tokenVariants(catalog, bird).map((c) => c.name)).toEqual([
      "Bird",
      "Bird // Bomb",
      "Bird // Buff",
      "Bird // Recruit",
    ]);
    expect(tokenFamily(catalog.find((c) => c.name === "Incinerate")!)).toBeNull();
  });

  it("groups the variants into one library item", () => {
    const page = libraryPage(catalog, { ...EMPTY_FILTERS, q: "Bird" });
    const birds = page.entries.filter((e) => e.card.name.startsWith("Bird"));
    expect(birds).toHaveLength(1);
    expect(birds[0]!.card.name).toBe("Bird");
    expect(birds[0]!.variants).toEqual(["Bird // Bomb", "Bird // Buff", "Bird // Recruit"]);
  });

  it("only groups what the search found and counts a family once", () => {
    const page = libraryPage(catalog, { ...EMPTY_FILTERS, q: "Bird // Buff" });
    expect(page.total).toBe(1);
    expect(page.entries[0]!.card.name).toBe("Bird // Buff");
    expect(page.entries[0]!.variants).toEqual([]);
    expect(libraryPage(catalog, EMPTY_FILTERS).total).toBe(groupLibraryEntries(catalog).length);
  });

  it("leaves ordinary cards alone", () => {
    const entries = groupLibraryEntries(catalog.filter((c) => c.supertype !== "token"));
    expect(entries).toHaveLength(catalog.filter((c) => c.supertype !== "token").length);
    expect(entries.every((e) => e.variants.length === 0)).toBe(true);
  });
});

describe("print facts", () => {
  it("reads the number from the Riftbound id", () => {
    expect(printNumber({ riftbound_id: "ogn-202-298" })).toBe("202");
    expect(printNumber({ riftbound_id: "unl-t02" })).toBe("T02");
  });

  it("gives set, number, rarity and artist when the catalog has them", () => {
    const card = catalog.find((c) => c.name === "Incinerate")!;
    const facts = printFacts(card.prints[0]!);
    expect(facts.setLabel).toContain("(");
    expect(facts.number).toMatch(/^\d+[a-z]?$/);
    expect(facts.rarity).toBeTruthy();
    expect(facts.artist).toBeTruthy();
  });

  it("lists the finishes of a special printing", () => {
    expect(
      printFacts({
        riftbound_id: "ogn-030a-298",
        set: "OGN",
        alternateArt: true,
        overnumbered: false,
        signature: true,
      }).finishes,
    ).toEqual(["Alternate Art", "Signature"]);
  });
});
