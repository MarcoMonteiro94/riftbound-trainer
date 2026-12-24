import { describe, expect, it } from "vitest";
import {
  DECK_ISSUE_CODES,
  STARTER_DECKS,
  deckListSchema,
  getCardCatalog,
  isLegal,
  legendChampionTags,
  validateDeck,
  type CatalogCard,
  type DeckIssueCode,
  type DeckList,
  type DeckListEntry,
} from "@/lib/sim/cards";
import { forbidNetwork } from "./no-network";

forbidNetwork();

const catalog = getCardCatalog();
const annie = STARTER_DECKS.find((deck) => deck.id === "annie")!;
const garen = STARTER_DECKS.find((deck) => deck.id === "garen")!;

/** A copy of the Annie starter (a legal deck built from the catalog) with some slots replaced. */
function annieWith(patch: Partial<DeckList>): DeckList {
  return {
    legend: annie.legend,
    champion: annie.champion,
    mainDeck: annie.mainDeck.map((entry) => ({ ...entry })),
    runes: annie.runes.map((entry) => ({ ...entry })),
    battlefields: [...annie.battlefields],
    ...patch,
  };
}

/** The Annie main deck with `count` copies of `from` swapped for `to`. */
function swap(from: string, to: string, count = 1): DeckListEntry[] {
  const entries = annie.mainDeck.map((entry) =>
    entry.name === from ? { ...entry, count: entry.count - count } : { ...entry },
  );
  return [...entries.filter((entry) => entry.count > 0), { name: to, count }];
}

const codes = (list: DeckList, cards: readonly CatalogCard[] = catalog): DeckIssueCode[] =>
  validateDeck(list, cards).map((issue) => issue.code);

describe("validateDeck: legal decks", () => {
  it.each([annie, garen].map((deck) => [deck.name, deck] as const))(
    "has no issues for the %s starter",
    (_, deck) => {
      expect(validateDeck(deck, catalog)).toEqual([]);
      expect(isLegal(deck)).toBe(true);
    },
  );

  it("uses the bundled catalog when none is given", () => {
    expect(validateDeck(annie)).toEqual([]);
  });

  it("counts the Chosen Champion toward the 40-card minimum (103.3)", () => {
    // 39 in the main deck plus the Chosen Champion is a 40-card Main Deck.
    const list = annieWith({
      mainDeck: annie.mainDeck.map((e) => (e.name === "Pouty Poro" ? { ...e, count: 2 } : e)),
    });
    expect(list.mainDeck.reduce((sum, e) => sum + e.count, 0)).toBe(39);
    expect(validateDeck(list, catalog)).toEqual([]);
  });

  it("allows the Chosen Champion plus 2 more copies in the main deck (103.3.b.1)", () => {
    const list = annieWith({ mainDeck: swap("Pouty Poro", "Annie - Fiery") });
    expect(list.mainDeck.filter((e) => e.name === "Annie - Fiery")).toHaveLength(2);
    expect(validateDeck(list, catalog)).toEqual([]);
  });

  it("allows colorless cards in any identity (103.2.b.5)", () => {
    const colorless: CatalogCard = {
      ...catalog.find((card) => card.name === "Pouty Poro")!,
      name: "Colorless Poro",
      domains: [],
    };
    const list = annieWith({ mainDeck: swap("Pouty Poro", "Colorless Poro") });
    expect(validateDeck(list, [...catalog, colorless])).toEqual([]);
  });
});

describe("validateDeck: one issue per rule", () => {
  it("main deck with 39 cards, Chosen Champion included → main-deck-size (103.3)", () => {
    const list = annieWith({
      mainDeck: annie.mainDeck.map((e) => (e.name === "Gust" ? { ...e, count: 1 } : { ...e })),
    });
    expect(codes(list)).toEqual(["main-deck-size"]);
  });

  it("4 copies of a name → copy-limit (103.3.b)", () => {
    const list = annieWith({ mainDeck: swap("Gust", "Pouty Poro") });
    expect(codes(list)).toEqual(["copy-limit"]);
    expect(validateDeck(list, catalog)[0]!.cards).toEqual(["Pouty Poro"]);
  });

  it("the Chosen Champion plus 3 copies in the main deck → copy-limit (103.3.b.1)", () => {
    const list = annieWith({ mainDeck: swap("Gust", "Annie - Fiery", 2) });
    expect(codes(list)).toEqual(["copy-limit"]);
  });

  it("sums repeated entries of the same name before the copy limit (103.3.b)", () => {
    // Incinerate now appears twice: 3 + 1 copies.
    const list = annieWith({ mainDeck: swap("Gust", "Incinerate") });
    expect(codes(list)).toEqual(["copy-limit"]);
  });

  it("card outside the domain identity → domain-identity (103.2.b.1, 103.2.b.3)", () => {
    const list = annieWith({ mainDeck: swap("Gust", "Adaptatron") });
    expect(codes(list)).toEqual(["domain-identity"]);
  });

  it("multi-domain card with a domain outside the identity → domain-identity (103.2.b.4)", () => {
    // Back to Back is Body/Order; Annie is Fury/Chaos.
    const list = annieWith({ mainDeck: swap("Gust", "Back to Back") });
    expect(codes(list)).toEqual(["domain-identity"]);
  });

  it("champion of another legend → champion-tag (103.3.a.2)", () => {
    const list = annieWith({ champion: "Draven - Showboat" });
    expect(codes(list)).toEqual(["champion-tag"]);
  });

  it("matches the legend's champion tag, not its other tags (103.3.a.2)", () => {
    // Kennen's legend is also tagged Yordle; Teemo is a Yordle but not a Kennen.
    const kennen = { name: "Kennen - Heart of the Tempest", tags: ["Yordle", "Kennen"] };
    expect(legendChampionTags(kennen)).toEqual(["Kennen"]);
  });

  it("a signature unit as Chosen Champion → champion-type (103.3.a.2)", () => {
    const list = annieWith({ champion: "Tibbers" });
    expect(codes(list)).toEqual(["champion-type"]);
  });

  it("11 runes → rune-deck-size (103.4.a)", () => {
    const list = annieWith({
      runes: [
        { name: "Fury Rune", count: 6 },
        { name: "Chaos Rune", count: 5 },
      ],
    });
    expect(codes(list)).toEqual(["rune-deck-size"]);
  });

  it("rune of the wrong domain → rune-domain (103.4.a.1)", () => {
    const list = annieWith({
      runes: [
        { name: "Fury Rune", count: 6 },
        { name: "Chaos Rune", count: 5 },
        { name: "Calm Rune", count: 1 },
      ],
    });
    expect(codes(list)).toEqual(["rune-domain"]);
  });

  it("repeated battlefield → battlefield-duplicate (103.5.c)", () => {
    const list = annieWith({ battlefields: ["Void Gate", "Void Gate", "Windswept Hillock"] });
    expect(codes(list)).toEqual(["battlefield-duplicate"]);
  });

  it("2 battlefields in a Duel → battlefield-count (103.5.a, 487.4)", () => {
    const list = annieWith({ battlefields: ["Void Gate", "Windswept Hillock"] });
    expect(codes(list)).toEqual(["battlefield-count"]);
  });

  it("signature of another champion → signature-tag (103.3.d.2)", () => {
    // Spinning Axe is a Fury/Chaos Draven signature: in Annie's identity, wrong tag.
    const list = annieWith({ mainDeck: swap("Gust", "Spinning Axe") });
    expect(codes(list)).toEqual(["signature-tag"]);
  });

  it("4 signature cards → signature-limit (103.3.d.1)", () => {
    // Tibbers is Annie's only signature in the catalog; a test catalog adds a second one.
    const second: CatalogCard = {
      ...catalog.find((card) => card.name === "Tibbers")!,
      name: "Tibbers Again",
    };
    const list = annieWith({ mainDeck: swap("Gust", "Tibbers Again", 2) });
    expect(codes(list, [...catalog, second])).toEqual(["signature-limit"]);
  });

  it("name not in the catalog → unknown-card", () => {
    const list = annieWith({ mainDeck: swap("Gust", "Not A Real Card") });
    expect(codes(list)).toEqual(["unknown-card"]);
    expect(validateDeck(list, catalog)[0]!.cards).toEqual(["Not A Real Card"]);
  });

  it("unknown legend → unknown-card only, skipping the checks that need it", () => {
    expect(codes(annieWith({ legend: "Nobody - Anywhere" }))).toEqual(["unknown-card"]);
  });

  it("a non-legend in the legend slot → legend-type (103.2)", () => {
    // Without a legend there is no identity or champion tag to check the rest against.
    expect(codes(annieWith({ legend: "Tibbers" }))).toEqual(["legend-type"]);
  });

  it("a rune in the main deck → main-deck-type (103.3)", () => {
    const list = annieWith({ mainDeck: swap("Gust", "Fury Rune") });
    expect(codes(list)).toEqual(["main-deck-type"]);
  });

  it("a token in the main deck → main-deck-type (103.3)", () => {
    const list = annieWith({ mainDeck: swap("Gust", "Gold // Buff") });
    expect(codes(list)).toEqual(["main-deck-type"]);
  });

  it("a unit in the rune deck → rune-type (103.4.a)", () => {
    const list = annieWith({
      runes: [
        { name: "Fury Rune", count: 6 },
        { name: "Chaos Rune", count: 5 },
        { name: "Pouty Poro", count: 1 },
      ],
    });
    expect(codes(list)).toEqual(["rune-type"]);
  });

  it("a unit as battlefield → battlefield-type (103.5)", () => {
    const list = annieWith({ battlefields: ["Void Gate", "Windswept Hillock", "Pouty Poro"] });
    expect(codes(list)).toEqual(["battlefield-type"]);
  });

  it("checks sideboard cards for existence, type and identity", () => {
    const list = annieWith({
      sideboard: [
        { name: "Abandon", count: 1 },
        { name: "Adaptatron", count: 1 },
        { name: "Nope", count: 1 },
      ],
    });
    expect(codes(list)).toEqual(["unknown-card", "domain-identity"]);
  });
});

describe("validateDeck: edge cases", () => {
  it("still checks every main deck card when the champion is unknown", () => {
    const list = annieWith({
      champion: "Nobody - Anywhere",
      mainDeck: [{ name: "Fury Rune", count: 1 }, ...annie.mainDeck.slice(1)],
    });
    expect(codes(list)).toEqual(["unknown-card", "main-deck-type"]);
  });

  it("counts sideboard copies toward the copy limit (Tournament Rules 403.4)", () => {
    // Pouty Poro is already 3 in the Main Deck; a copy in the sideboard is a 4th.
    const list = annieWith({ sideboard: [{ name: "Pouty Poro", count: 1 }] });
    expect(codes(list)).toEqual(["copy-limit"]);
    expect(validateDeck(list, catalog)[0]!.cards).toEqual(["Pouty Poro"]);
  });

  it("counts the Chosen Champion, Main Deck and sideboard together for 3 copies", () => {
    // Annie - Fiery: 1 in the Main Deck + 1 Chosen Champion + 1 sideboard = 3 (legal).
    const legal = annieWith({ sideboard: [{ name: "Annie - Fiery", count: 1 }] });
    expect(validateDeck(legal, catalog)).toEqual([]);
    const illegal = annieWith({ sideboard: [{ name: "Annie - Fiery", count: 2 }] });
    expect(codes(illegal)).toEqual(["copy-limit"]);
  });

  it("keeps the signature limit on the Main Deck", () => {
    const second: CatalogCard = {
      ...catalog.find((card) => card.name === "Tibbers")!,
      name: "Tibbers Again",
    };
    // 2 Tibbers + 1 Tibbers Again = 3 signatures in the Main Deck; one more in
    // the sideboard still does not exceed the Main Deck signature limit.
    const legal = annieWith({
      mainDeck: swap("Gust", "Tibbers Again"),
      sideboard: [{ name: "Tibbers", count: 1 }],
    });
    expect(codes(legal, [...catalog, second])).toEqual([]);
  });

  it("allows an optional sideboard of up to 10 cards, and refuses 11 (403.3)", () => {
    // 10 distinct legal sideboard names under Annie's Fury/Chaos identity.
    const names = [
      "Abandon",
      "Acceptable Losses",
      "Against the Odds",
      "An Offer You Can't Refuse",
      "Ancient Warmonger",
      "Angle Shot",
      "Angler Beast",
      "Angler Wyrm",
      "Antagonistic Apparatus",
      "Arena Kingpin",
      "Armed Assailant",
    ];
    const ten = annieWith({
      sideboard: names.slice(0, 10).map((name) => ({ name, count: 1 })),
    });
    expect(validateDeck(ten, catalog)).toEqual([]);
    const eleven = annieWith({
      sideboard: names.map((name) => ({ name, count: 1 })),
    });
    expect(codes(eleven)).toEqual(["sideboard-size"]);
    expect(validateDeck(eleven, catalog)[0]!.message).toBe(
      "The Sideboard has 11 cards; the maximum is 10.",
    );
  });

  it("checks sideboard cards for Main Deck type", () => {
    const list = annieWith({ sideboard: [{ name: "Fury Rune", count: 1 }] });
    expect(codes(list)).toEqual(["main-deck-type"]);
  });

  it("checks the signature tag of sideboard cards (103.3.d.2)", () => {
    const list = annieWith({ sideboard: [{ name: "Spinning Axe", count: 1 }] });
    expect(codes(list)).toEqual(["signature-tag"]);
  });
});

describe("DeckIssue", () => {
  it("has an English message and the names involved", () => {
    const [issue] = validateDeck(annieWith({ mainDeck: swap("Gust", "Adaptatron") }), catalog);
    expect(issue).toEqual({
      code: "domain-identity",
      message: expect.stringContaining("domain identity"),
      cards: ["Adaptatron"],
    });
  });

  it("returns issues in DECK_ISSUE_CODES order, deterministically", () => {
    const list = annieWith({
      champion: "Draven - Showboat",
      battlefields: ["Void Gate", "Void Gate", "Windswept Hillock"],
      mainDeck: swap("Gust", "Not A Real Card"),
    });
    const first = codes(list);
    expect(first).toEqual(["unknown-card", "champion-tag", "battlefield-duplicate"]);
    expect(codes(list)).toEqual(first);
  });

  it("lists every code once", () => {
    expect(new Set(DECK_ISSUE_CODES).size).toBe(DECK_ISSUE_CODES.length);
  });
});

describe("deckListSchema", () => {
  it("accepts the starters", () => {
    for (const deck of STARTER_DECKS) expect(deckListSchema.safeParse(deck).success).toBe(true);
  });

  it("rejects non-positive or fractional counts", () => {
    for (const count of [0, -1, 1.5]) {
      const list = annieWith({ mainDeck: [{ name: "Gust", count }] });
      expect(deckListSchema.safeParse(list).success).toBe(false);
    }
  });

  describe("singular counts read in the singular", () => {
    const messageOf = (list: DeckList, code: DeckIssueCode) =>
      validateDeck(list, catalog).find((issue) => issue.code === code)?.message;

    it("1 card, 1 rune and 1 Battlefield", () => {
      const list = annieWith({
        mainDeck: [],
        runes: [annie.runes[0]!],
        battlefields: ["Void Gate"],
      });
      expect(messageOf(list, "main-deck-size")).toBe(
        "The Main Deck has 1 card with the Chosen Champion; the minimum is 40.",
      );
      expect(
        messageOf({ ...list, runes: [{ name: annie.runes[0]!.name, count: 1 }] }, "rune-deck-size"),
      ).toBe("The Rune Deck has 1 rune; it needs exactly 12.");
      expect(messageOf(list, "battlefield-count")).toBe(
        "The deck has 1 Battlefield; the mode asks for 3.",
      );
    });
  });
});
