import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/guard", () => ({
  requireApiUser: async () => ({
    user: { id: "test", email: null, displayName: null },
    response: null,
  }),
}));
import {
  CARD_PAGE_SIZE,
  DECK_PAGE_SIZE,
  catalogPage,
  deckCatalogPage,
  fromCatalogIndex,
  getCardCatalog,
  parseCatalogFilters,
  parseDeckCatalogQuery,
  parsePageWindow,
  toCatalogIndex,
} from "@/lib/sim/cards";
import { GET as cardsRoute } from "@/app/api/cards/route";
import { GET as cardDetailsRoute } from "@/app/api/cards/details/route";
import { GET as deckCatalogRoute } from "@/app/api/decks/catalog/route";

const catalog = getCardCatalog();

describe("compact catalog index", () => {
  it("round-trips the logic fields and omits rules text, art and printings", () => {
    const index = toCatalogIndex(catalog);
    const summaries = fromCatalogIndex(index);
    expect(summaries).toHaveLength(catalog.length);
    expect(summaries[0]).toEqual({
      name: catalog[0]!.name,
      type: catalog[0]!.type,
      supertype: catalog[0]!.supertype,
      domains: catalog[0]!.domains,
      energyCost: catalog[0]!.energyCost,
      tags: catalog[0]!.tags,
      supported: true,
    });
    const serialized = JSON.stringify(index);
    expect(serialized).not.toContain("rulesText");
    expect(serialized).not.toContain("imageUrl");
    expect(serialized).not.toContain("printedKeywords");
  });

  it("stays far below the initial payload budget", () => {
    // Raised from 64 KB when Radiance (issue #463) added 168 cards.
    expect(JSON.stringify(toCatalogIndex(catalog)).length).toBeLessThan(80 * 1024);
  });
});

describe("server catalog pages", () => {
  it("returns the filtered total with one page of cards", () => {
    const filters = parseCatalogFilters(new URLSearchParams("domain=fury&type=spell"));
    const page = catalogPage(catalog, filters, 0, CARD_PAGE_SIZE);
    const all = catalogPage(catalog, filters, 0, catalog.length);
    expect(page.total).toBe(all.total);
    expect(page.total).toBeGreaterThan(CARD_PAGE_SIZE);
    expect(page.cards).toHaveLength(CARD_PAGE_SIZE);
    expect(page.cards.every((c) => c.type === "spell" && c.domains.includes("fury"))).toBe(true);
    expect(serializedSize(page)).toBeLessThan(60 * 1024);
  });

  it("pages with offset and keeps the same total", () => {
    const filters = parseCatalogFilters(new URLSearchParams(""));
    const first = catalogPage(catalog, filters, 0, CARD_PAGE_SIZE);
    const second = catalogPage(catalog, filters, CARD_PAGE_SIZE, CARD_PAGE_SIZE);
    expect(second.total).toBe(first.total);
    expect(second.cards[0]?.name).not.toBe(first.cards[0]?.name);
  });

  it("clamps untrusted paging parameters", () => {
    expect(parsePageWindow(new URLSearchParams("offset=-4&limit=999"), CARD_PAGE_SIZE)).toEqual({
      offset: 0,
      limit: 60,
    });
    expect(parsePageWindow(new URLSearchParams("offset=oops&limit=x"), CARD_PAGE_SIZE)).toEqual({
      offset: 0,
      limit: CARD_PAGE_SIZE,
    });
  });

  it("filters deck-builder candidates by legend, slot, text, type and cost", () => {
    const query = parseDeckCatalogQuery(
      new URLSearchParams("legend=Annie - Dark Child&slot=main&type=spell&cost=2&q=deal"),
    );
    const page = deckCatalogPage(catalog, query);
    expect(page.total).toBeGreaterThan(0);
    expect(page.total).toBeLessThanOrEqual(10);
    for (const card of page.cards) {
      expect(card.type).toBe("spell");
      expect(card.energyCost).toBe(2);
      expect(card.name.toLowerCase()).not.toBe("");
      expect(card.rulesText.join(" ").toLowerCase()).toContain("deal");
    }
    expect(query.limit).toBe(DECK_PAGE_SIZE);
  });

  it("offers the same Main Deck candidates and filters for the sideboard slot", () => {
    const main = deckCatalogPage(
      catalog,
      parseDeckCatalogQuery(new URLSearchParams("legend=Annie - Dark Child&slot=main&limit=60")),
    );
    const sideboard = deckCatalogPage(
      catalog,
      parseDeckCatalogQuery(
        new URLSearchParams("legend=Annie - Dark Child&slot=sideboard&limit=60"),
      ),
    );
    expect(sideboard).toEqual(main);
    const spell = parseDeckCatalogQuery(
      new URLSearchParams("legend=Annie - Dark Child&slot=sideboard&type=spell&cost=2&limit=60"),
    );
    expect(spell.slot).toBe("sideboard");
    expect(spell.type).toBe("spell");
    expect(spell.cost).toBe(2);
    const filtered = deckCatalogPage(catalog, spell);
    expect(filtered.total).toBeGreaterThan(0);
    expect(filtered.cards.every((card) => card.type === "spell" && card.energyCost === 2)).toBe(
      true,
    );
  });

  it("filters deck-builder candidates by domain chips, including Colorless", () => {
    const fury = deckCatalogPage(
      catalog,
      parseDeckCatalogQuery(
        new URLSearchParams("legend=Annie - Dark Child&slot=main&domain=fury&limit=60"),
      ),
    );
    expect(fury.total).toBeGreaterThan(0);
    expect(fury.cards.every((card) => card.domains.includes("fury"))).toBe(true);
    const colorless = deckCatalogPage(
      catalog,
      parseDeckCatalogQuery(
        new URLSearchParams("legend=Annie - Dark Child&slot=main&domain=colorless&limit=60"),
      ),
    );
    expect(colorless.cards.every((card) => card.domains.length === 0)).toBe(true);
  });

  it("returns no candidates without a legend and pages the rest", () => {
    const none = deckCatalogPage(catalog, parseDeckCatalogQuery(new URLSearchParams("")));
    expect(none).toEqual({ total: 0, cards: [] });
    const params = new URLSearchParams("legend=Annie - Dark Child&slot=main&limit=10");
    const first = deckCatalogPage(catalog, parseDeckCatalogQuery(params));
    params.set("offset", "10");
    const second = deckCatalogPage(catalog, parseDeckCatalogQuery(params));
    expect(first.cards).toHaveLength(10);
    expect(second.total).toBe(first.total);
    expect(second.cards[0]?.name).not.toBe(first.cards[0]?.name);
  });
});

describe("catalog API routes", () => {
  it("/api/cards returns only the requested page with the filtered total", async () => {
    const response = await cardsRoute(
      new Request("http://localhost/api/cards?type=spell&limit=5&offset=0"),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      total: number;
      entries: { card: { name: string } }[];
    };
    expect(body.total).toBeGreaterThan(5);
    expect(body.entries).toHaveLength(5);
    expect(JSON.stringify(body).length).toBeLessThan(30 * 1024);
  });

  it("/api/cards/details returns only the named cards", async () => {
    const response = await cardDetailsRoute(
      new Request("http://localhost/api/cards/details?name=Incinerate&name=Void%20Gate"),
    );
    const body = (await response.json()) as { name: string }[];
    expect(body.map((card) => card.name).sort()).toEqual(["Incinerate", "Void Gate"]);
  });

  it("/api/decks/catalog returns the candidate page for the editor", async () => {
    const response = await deckCatalogRoute(
      new Request(
        "http://localhost/api/decks/catalog?legend=Annie%20-%20Dark%20Child&slot=main&limit=3",
      ),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      total: number;
      cards: { name: string; rulesText: string[] }[];
    };
    expect(body.total).toBeGreaterThan(3);
    expect(body.cards).toHaveLength(3);
    expect(body.cards[0]!.rulesText.length).toBeGreaterThan(0);
  });
});

function serializedSize(value: unknown): number {
  return JSON.stringify(value).length;
}
