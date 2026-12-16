import { describe, expect, it } from "vitest";
import { getCardCatalog } from "@/lib/sim/cards";
import { UNSCRIPTED_CARD, unsupportedCatalogCard } from "./fixtures/unsupported-card";
import {
  activeFilterCount,
  catalogFacets,
  catalogFiltersToParams,
  filterCatalog,
  parseCatalogFilters,
  EMPTY_FILTERS,
} from "@/lib/sim/cards/catalog-filter";

const cards = getCardCatalog();
const parse = (qs: string) => parseCatalogFilters(new URLSearchParams(qs));

describe("parseCatalogFilters", () => {
  it("reads every filter from the query string", () => {
    expect(
      parse("q=fire+bolt&domain=fury,calm&type=spell&cost=1,7&keyword=Action&set=OGN"),
    ).toEqual({
      q: "fire bolt",
      domains: ["fury", "calm"],
      type: "spell",
      costs: [1, 7],
      keyword: "Action",
      set: "OGN",
      playable: false,
    });
  });

  it("ignores invalid values instead of failing", () => {
    expect(parse("domain=fury,nope&type=dragon&cost=x,2,99,-1&q=")).toEqual({
      ...EMPTY_FILTERS,
      domains: ["fury"],
      costs: [2],
    });
  });

  it("reads the trainer-ready toggle only as playable=1", () => {
    expect(parse("playable=1").playable).toBe(true);
    expect(parse("playable=true").playable).toBe(false);
    expect(parse("").playable).toBe(false);
  });

  it("round-trips through the query string and omits empty filters", () => {
    expect(catalogFiltersToParams(EMPTY_FILTERS).toString()).toBe("");
    const f = parse("type=spell&domain=fury&cost=2&q=incinerate&playable=1");
    expect(parse(catalogFiltersToParams(f).toString())).toEqual(f);
    expect(catalogFiltersToParams(f).get("playable")).toBe("1");
  });
});

describe("filterCatalog", () => {
  it("returns the whole catalog with no filters", () => {
    expect(filterCatalog(cards, EMPTY_FILTERS)).toHaveLength(cards.length);
  });

  it("finds Incinerate by name, case-insensitive", () => {
    const found = filterCatalog(cards, parse("q=INCINERATE"));
    expect(found.map((c) => c.name)).toContain("Incinerate");
  });

  it("searches the rules text too, ignoring symbols and brackets", () => {
    const found = filterCatalog(cards, parse("q=deal 2 to a unit"));
    expect(found.some((c) => c.name === "Incinerate")).toBe(true);
  });

  it("requires every search word to match", () => {
    expect(filterCatalog(cards, parse("q=incinerate zzzzqq"))).toHaveLength(0);
  });

  it("Fury + spell shows only Fury spells", () => {
    const found = filterCatalog(cards, parse("domain=fury&type=spell"));
    expect(found.length).toBeGreaterThan(5);
    for (const card of found) {
      expect(card.type).toBe("spell");
      expect(card.domains).toContain("fury");
    }
  });

  it("several domains match any of them", () => {
    const found = filterCatalog(cards, parse("domain=fury,calm"));
    for (const card of found) {
      expect(card.domains.some((d) => d === "fury" || d === "calm")).toBe(true);
    }
  });

  it("cost 7 means 7 or more", () => {
    const found = filterCatalog(cards, parse("cost=7"));
    expect(found.length).toBeGreaterThan(0);
    for (const card of found) expect(card.energyCost).toBeGreaterThanOrEqual(7);
  });

  it("cost 0 matches energy cost 0 only", () => {
    for (const card of filterCatalog(cards, parse("cost=0"))) expect(card.energyCost).toBe(0);
  });

  it("playable=1 keeps only cards the trainer fully supports", () => {
    const withUnsupported = [...cards, unsupportedCatalogCard()];
    const found = filterCatalog(withUnsupported, parse("playable=1"));
    expect(found.length).toBeGreaterThan(0);
    expect(found.length).toBeLessThan(withUnsupported.length);
    const names = found.map((c) => c.name);
    expect(names).toContain("Incinerate");
    expect(names).toContain("Vanguard Sergeant");
    expect(names).toContain("Unlicensed Armory");
    expect(names).not.toContain(UNSCRIPTED_CARD);
  });

  it("filters by keyword and set", () => {
    for (const card of filterCatalog(cards, parse("keyword=Tank"))) {
      expect(card.printedKeywords.some((k) => k.name === "Tank")).toBe(true);
    }
    for (const card of filterCatalog(cards, parse("set=OGN"))) {
      expect(card.prints.some((p) => p.set === "OGN")).toBe(true);
    }
  });
});

describe("catalogFacets", () => {
  it("lists the keywords and sets present in the catalog, sorted", () => {
    const facets = catalogFacets(cards);
    expect(facets.keywords).toContain("Action");
    expect(facets.sets).toContain("OGN");
    expect([...facets.keywords]).toEqual([...facets.keywords].sort());
  });
});

describe("activeFilterCount", () => {
  it("counts every active filter value but not the search", () => {
    expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
    expect(activeFilterCount(parse("q=deal"))).toBe(0);
    expect(
      activeFilterCount(
        parse("q=deal&domain=fury,calm&type=spell&cost=2,3&keyword=Assault&set=OGN&playable=1"),
      ),
    ).toBe(8);
  });
});
