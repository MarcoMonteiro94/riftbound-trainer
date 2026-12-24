import { describe, expect, it } from "vitest";
import {
  addBlockReason,
  addCard,
  averageEnergyCost,
  candidatesFor,
  catalogDomains,
  championOptions,
  copiesInDeck,
  copiesInMainDeck,
  costCurve,
  deckBreakdown,
  deckCounts,
  mainDeckCounterText,
  emptyDeckList,
  filterByDomain,
  findLegend,
  getCardCatalog,
  legendOptions,
  removeCard,
  setChampion,
  setLegend,
  validateDeck,
  STARTER_DECKS,
  type CatalogCard,
  type DeckList,
} from "@/lib/sim/cards";

const catalog = getCardCatalog();
const card = (name: string): CatalogCard => {
  const found = catalog.find((c) => c.name === name);
  if (!found) throw new Error(`no card ${name}`);
  return found;
};
const annie = STARTER_DECKS[0]!;

const withAnnie = (): DeckList =>
  setChampion(setLegend(emptyDeckList(), annie.legend, catalog), annie.champion);

describe("legend and champion pickers", () => {
  it("lists only legends, by name", () => {
    const legends = legendOptions(catalog);
    expect(legends.length).toBeGreaterThan(10);
    expect(legends.every((c) => c.type === "legend")).toBe(true);
    expect(legends.map((c) => c.name)).toEqual([...legends.map((c) => c.name)].sort());
  });

  it("offers only legends that have at least one Chosen Champion in the catalog (#887)", () => {
    const legends = legendOptions(catalog);
    expect(legends.every((legend) => championOptions(catalog, legend).length > 0)).toBe(true);
    expect(legends.map((c) => c.name)).not.toContain("Singed - Mad Chemist");
    expect(championOptions(catalog, card("Singed - Mad Chemist"))).toEqual([]);
    expect(legends.map((c) => c.name)).toContain(annie.legend);
  });

  it("offers only champion units of the legend", () => {
    const options = championOptions(catalog, card(annie.legend));
    expect(options.map((c) => c.name)).toContain(annie.champion);
    expect(options.every((c) => c.type === "unit" && c.supertype === "champion")).toBe(true);
    expect(championOptions(catalog, undefined)).toEqual([]);
  });

  it("filters the catalog by the legend's domain identity", () => {
    const legend = card(annie.legend);
    for (const slot of ["main", "rune", "battlefield", "sideboard"] as const) {
      const cards = candidatesFor(catalog, legend, slot);
      expect(cards.length).toBeGreaterThan(0);
      for (const c of cards) expect(c.domains.every((d) => legend.domains.includes(d))).toBe(true);
    }
    expect(candidatesFor(catalog, legend, "rune").every((c) => c.type === "rune")).toBe(true);
    expect(candidatesFor(catalog, legend, "main").some((c) => c.type === "rune")).toBe(false);
    expect(candidatesFor(catalog, undefined, "main")).toEqual([]);
  });

  it("changing the legend drops cards and a champion that no longer fit", () => {
    const list = { ...withAnnie(), mainDeck: annie.mainDeck.slice(1), runes: annie.runes };
    const garen = setLegend(list, STARTER_DECKS[1]!.legend, catalog);
    expect(garen.legend).toBe(STARTER_DECKS[1]!.legend);
    expect(garen.champion).toBe("");
    expect(garen.mainDeck.length).toBeLessThan(list.mainDeck.length);
    expect(garen.runes).toEqual([]);
    expect(setLegend(list, "No such legend", catalog)).toBe(list);
  });
});

describe("adding and removing cards", () => {
  it("blocks every add before a legend is chosen", () => {
    const reason = addBlockReason(emptyDeckList(), card("Incinerate"), "main", catalog);
    expect(reason).toMatch(/Choose a Legend first/);
  });

  it("blocks the 4th copy and explains the limit", () => {
    let list = withAnnie();
    const incinerate = card("Incinerate");
    for (let i = 0; i < 3; i++) list = addCard(list, incinerate, "main", catalog);
    expect(copiesInMainDeck(list, "Incinerate")).toBe(3);
    const reason = addBlockReason(list, incinerate, "main", catalog);
    expect(reason).toMatch(/at most 3 copies/);
    expect(addCard(list, incinerate, "main", catalog)).toBe(list);
  });

  it("counts the Chosen Champion as a copy", () => {
    let list = withAnnie();
    const fiery = card(annie.champion);
    list = addCard(addCard(list, fiery, "main", catalog), fiery, "main", catalog);
    expect(copiesInMainDeck(list, fiery.name)).toBe(3);
    expect(addBlockReason(list, fiery, "main", catalog)).toMatch(/Chosen Champion counts as one/);
  });

  it("blocks cards outside the domain identity and non-main-deck types", () => {
    const list = withAnnie();
    const outside = catalog.find((c) => c.type === "unit" && c.domains.includes("order"))!;
    expect(addBlockReason(list, outside, "main", catalog)).toMatch(/domain identity/);
    expect(addBlockReason(list, card("Fury Rune"), "main", catalog)).toMatch(/only Units/);
    expect(addBlockReason(list, card("Incinerate"), "rune", catalog)).toMatch(/not a Rune/);
  });

  it("caps runes at 12 and battlefields at 3, with no repeated battlefield", () => {
    let list = withAnnie();
    const fury = card("Fury Rune");
    for (let i = 0; i < 12; i++) list = addCard(list, fury, "rune", catalog);
    expect(deckCounts(list).runes).toBe(12);
    expect(addBlockReason(list, fury, "rune", catalog)).toMatch(/exactly 12/);

    const [a, b, c, d] = candidatesFor(catalog, card(annie.legend), "battlefield");
    list = addCard(addCard(list, a!, "battlefield", catalog), b!, "battlefield", catalog);
    expect(addBlockReason(list, a!, "battlefield", catalog)).toMatch(/different names/);
    list = addCard(list, c!, "battlefield", catalog);
    expect(addBlockReason(list, d!, "battlefield", catalog)).toMatch(/exactly 3/);
  });

  it("removes one copy at a time and drops the entry at zero", () => {
    let list = withAnnie();
    const gust = card("Gust");
    list = addCard(addCard(list, gust, "main", catalog), gust, "main", catalog);
    list = removeCard(list, "Gust", "main");
    expect(list.mainDeck).toEqual([{ name: "Gust", count: 1 }]);
    list = removeCard(list, "Gust", "main");
    expect(list.mainDeck).toEqual([]);
    expect(removeCard(list, "Gust", "main").mainDeck).toEqual([]);
    const withBf = addCard(
      list,
      candidatesFor(catalog, card(annie.legend), "battlefield")[0]!,
      "battlefield",
      catalog,
    );
    expect(removeCard(withBf, withBf.battlefields[0]!, "battlefield").battlefields).toEqual([]);
  });

  it("keeps entries sorted by name", () => {
    let list = withAnnie();
    for (const name of ["Gust", "Flash", "Incinerate"])
      list = addCard(list, card(name), "main", catalog);
    expect(list.mainDeck.map((e) => e.name)).toEqual(["Flash", "Gust", "Incinerate"]);
  });
});

describe("counters, curve and legality", () => {
  it("counts the Main Deck with the Chosen Champion and the sideboard", () => {
    expect(deckCounts(emptyDeckList())).toEqual({
      main: 0,
      runes: 0,
      battlefields: 0,
      sideboard: 0,
    });
    expect(deckCounts(withAnnie())).toEqual({
      main: 1,
      runes: 0,
      battlefields: 0,
      sideboard: 0,
    });
    expect(
      deckCounts({ ...withAnnie(), sideboard: [{ name: "Abandon", count: 2 }] }).sideboard,
    ).toBe(2);
  });

  it("shows the Main Deck counter as a minimum once past 40, never as an overflow", () => {
    expect(mainDeckCounterText(0)).toBe("0/40");
    expect(mainDeckCounterText(40)).toBe("40/40");
    expect(mainDeckCounterText(41)).toBe("41 (min 40)");
  });

  it("builds a legal deck from empty with the editor operations", () => {
    let list = withAnnie();
    for (const { name, count } of annie.mainDeck)
      for (let i = 0; i < count - (name === annie.champion ? 1 : 0); i++)
        list = addCard(list, card(name), "main", catalog);
    for (const { name, count } of annie.runes)
      for (let i = 0; i < count; i++) list = addCard(list, card(name), "rune", catalog);
    for (const name of annie.battlefields) list = addCard(list, card(name), "battlefield", catalog);
    expect(deckCounts(list)).toEqual({ main: 40, runes: 12, battlefields: 3, sideboard: 0 });
    expect(validateDeck(list)).toEqual([]);
  });

  it("buckets the cost curve, costs of 7 or more in the last bar", () => {
    let list = withAnnie();
    const costs = new Map<number, string>();
    for (const c of catalog)
      if (
        c.energyCost !== null &&
        !costs.has(c.energyCost) &&
        addBlockReason(list, c, "main", catalog) === null
      )
        costs.set(c.energyCost, c.name);
    for (const name of costs.values()) list = addCard(list, card(name), "main", catalog);
    const curve = costCurve(list, catalog);
    expect(curve).toHaveLength(8);
    expect(curve.reduce((a, b) => a + b, 0)).toBe(list.mainDeck.length + 1);
    expect(findLegend(list, catalog)?.name).toBe(annie.legend);
  });
});

describe("workspace filters and breakdown", () => {
  it("filters the catalog by a domain, keeping every card that carries it", () => {
    const legend = card(annie.legend);
    const candidates = candidatesFor(catalog, legend, "main");
    const fury = filterByDomain(candidates, "fury");
    const chaos = filterByDomain(candidates, "chaos");
    expect(fury.length).toBeGreaterThan(0);
    expect(chaos.length).toBeGreaterThan(0);
    expect(fury.every((c) => c.domains.includes("fury"))).toBe(true);
    expect(chaos.every((c) => c.domains.includes("chaos"))).toBe(true);
    expect(filterByDomain(candidates, null)).toEqual(candidates);
    expect(fury.some((c) => c.name === "Incinerate")).toBe(true);
    expect(fury.some((c) => c.name === "Gust")).toBe(false);
  });

  it("offers only the domains of the Legend that have cards, plus Colorless when present", () => {
    const legend = card(annie.legend);
    const main = candidatesFor(catalog, legend, "main");
    // Radiance (issue #463) brought neutral cards, so Colorless is present for every Legend.
    expect(catalogDomains(main, legend)).toEqual(["fury", "chaos", "colorless"]);
    const colorless = { ...card("Gust"), domains: [] as CatalogCard["domains"] };
    expect(catalogDomains([...main, colorless], legend)).toEqual(["fury", "chaos", "colorless"]);
    const filtered = filterByDomain([...main, colorless], "colorless");
    expect(filtered).toContain(colorless);
    expect(filtered.every((c) => c.domains.length === 0)).toBe(true);
  });

  it("breaks the Main Deck down by type and domain, Chosen Champion included", () => {
    let list = withAnnie();
    list = addCard(list, card("Incinerate"), "main", catalog);
    list = addCard(list, card("Incinerate"), "main", catalog);
    list = addCard(list, card("Gust"), "main", catalog);
    const breakdown = deckBreakdown(list, catalog);
    expect(breakdown.total).toBe(4);
    expect(breakdown.types).toEqual({ unit: 1, gear: 0, spell: 3 });
    expect(breakdown.domains).toEqual({
      fury: 3,
      calm: 0,
      mind: 0,
      body: 0,
      chaos: 1,
      order: 0,
      colorless: 0,
    });
  });

  it("computes the average Energy cost of the Main Deck", () => {
    expect(averageEnergyCost(emptyDeckList(), catalog)).toBeNull();
    let list = withAnnie();
    list = addCard(list, card("Incinerate"), "main", catalog);
    list = addCard(list, card("Gust"), "main", catalog);
    // Annie - Fiery costs 5; Incinerate 2; Gust 1.
    expect(averageEnergyCost(list, catalog)).toBeCloseTo(8 / 3, 5);
  });
});

describe("sideboard editing", () => {
  it("adds and removes sideboard copies, keeps entries sorted and omits an empty sideboard", () => {
    let list = withAnnie();
    list = addCard(list, card("Flash"), "sideboard", catalog);
    list = addCard(list, card("Abandon"), "sideboard", catalog);
    list = addCard(list, card("Flash"), "sideboard", catalog);
    expect(list.sideboard).toEqual([
      { name: "Abandon", count: 1 },
      { name: "Flash", count: 2 },
    ]);
    list = removeCard(list, "Abandon", "sideboard");
    list = removeCard(list, "Flash", "sideboard");
    list = removeCard(list, "Flash", "sideboard");
    expect(list).not.toHaveProperty("sideboard");
    expect(deckCounts(list).sideboard).toBe(0);
  });

  it("caps the sideboard at 10 cards and explains why the 11th is blocked", () => {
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
    let list = withAnnie();
    for (const name of names.slice(0, 10)) list = addCard(list, card(name), "sideboard", catalog);
    expect(deckCounts(list).sideboard).toBe(10);
    const reason = addBlockReason(list, card(names[10]!), "sideboard", catalog);
    expect(reason).toBe("The Sideboard is full: it holds at most 10 cards. Remove one first.");
    expect(addCard(list, card(names[10]!), "sideboard", catalog)).toBe(list);
  });

  it("counts copies across Main Deck, sideboard and Chosen Champion", () => {
    let list = withAnnie();
    for (let i = 0; i < 2; i++) list = addCard(list, card("Flash"), "main", catalog);
    expect(copiesInMainDeck(list, "Flash")).toBe(2);
    expect(copiesInDeck(list, "Flash")).toBe(2);
    list = addCard(list, card("Flash"), "sideboard", catalog);
    expect(copiesInDeck(list, "Flash")).toBe(3);
    expect(addBlockReason(list, card("Flash"), "sideboard", catalog)).toMatch(/at most 3 copies/);
    expect(addBlockReason(list, card("Flash"), "main", catalog)).toMatch(/at most 3 copies/);

    // Annie - Fiery: Chosen Champion + 1 Main Deck copy already; a sideboard copy is legal
    // and a second one is not.
    let fiery = withAnnie();
    fiery = addCard(fiery, card(annie.champion), "main", catalog);
    expect(copiesInDeck(fiery, annie.champion)).toBe(2);
    fiery = addCard(fiery, card(annie.champion), "sideboard", catalog);
    expect(copiesInDeck(fiery, annie.champion)).toBe(3);
    expect(addBlockReason(fiery, card(annie.champion), "sideboard", catalog)).toMatch(
      /Chosen Champion counts as one/,
    );
  });

  it("blocks cards that cannot go in the sideboard and drops them when changing the Legend", () => {
    let list = withAnnie();
    expect(addBlockReason(list, card("Fury Rune"), "sideboard", catalog)).toMatch(
      /cannot go in the Sideboard/,
    );
    const outside = catalog.find((c) => c.type === "unit" && c.domains.includes("order"))!;
    expect(addBlockReason(list, outside, "sideboard", catalog)).toMatch(/domain identity/);
    expect(addBlockReason(list, card("Spinning Axe"), "sideboard", catalog)).toMatch(
      /Signature card of another champion/,
    );
    list = addCard(list, card("Abandon"), "sideboard", catalog);
    list = addCard(list, card("Flash"), "sideboard", catalog);
    const garen = setLegend(list, STARTER_DECKS[1]!.legend, catalog);
    expect(garen).not.toHaveProperty("sideboard");
  });
});

describe("Main Deck count and validation agree (#759)", () => {
  it("both count the Chosen Champion only when one is picked", () => {
    const sizeIssue = (list: DeckList) =>
      validateDeck(list, catalog).find((issue) => issue.code === "main-deck-size");
    for (const starter of STARTER_DECKS) {
      const list: DeckList = {
        legend: starter.legend,
        champion: starter.champion,
        mainDeck: starter.mainDeck,
        runes: starter.runes,
        battlefields: starter.battlefields,
      };
      const counts = deckCounts(list);
      expect(sizeIssue(list) === undefined, starter.legend).toBe(counts.main >= 40);
      // Without the Champion the same cards fall one short on both sides.
      const noChampion = { ...list, champion: "" };
      expect(deckCounts(noChampion).main, starter.legend).toBe(counts.main - 1);
      expect(sizeIssue(noChampion) === undefined, starter.legend).toBe(
        deckCounts(noChampion).main >= 40,
      );
    }
  });
});
