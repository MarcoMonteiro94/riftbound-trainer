import { describe, expect, it } from "vitest";
import {
  archiveFeatured,
  deckCurve,
  deckPreviewRows,
  landingStats,
  libraryPreview,
  SPOTLIGHT_ROTATION,
  spotlightCard,
  STARTER_COVERS,
  starterPracticeHref,
  starterShowcases,
} from "@/app/landing-model";
import {
  findCatalogCard,
  getCardCatalog,
  libraryCardCount,
  libraryPage,
  parseCatalogFilters,
  STARTER_DECKS,
} from "@/lib/sim/cards";
import { DOMAINS } from "@/lib/sim/engine";

describe("landing model", () => {
  it("derives the stats from the real catalog and starters", () => {
    const cards = getCardCatalog();
    expect(landingStats(cards)).toEqual({
      cards: libraryCardCount(cards),
      starters: STARTER_DECKS.length,
      domains: DOMAINS.length,
    });
    // The home, /login and /cards headline all use the library count, so they agree (#712).
    expect(landingStats(cards).cards).toBe(
      libraryPage(cards, parseCatalogFilters(new URLSearchParams())).total,
    );
    expect(landingStats(cards).cards).toBeLessThanOrEqual(cards.length);
  });

  it("resolves every curated name to a real catalog card with art", () => {
    const expressions = [
      ...archiveFeatured(),
      ...libraryPreview(),
      ...SPOTLIGHT_ROTATION.map((name) => {
        const card = findCatalogCard(name);
        expect(card, name).toBeDefined();
        return card!;
      }),
      ...starterShowcases().flatMap((starter) => starter.covers),
    ];
    expect(expressions.length).toBeGreaterThan(0);
    for (const card of expressions) {
      expect(findCatalogCard(card.name), card.name).toBe(card);
      expect(card.imageUrl, card.name).toBeTruthy();
    }
  });

  it("only rotates cards with rules text, so no day shows an empty box", () => {
    for (let day = 0; day < SPOTLIGHT_ROTATION.length; day += 1) {
      const card = spotlightCard(day);
      expect(card.rulesText.length, card.name).toBeGreaterThan(0);
    }
  });

  it("rotates the spotlight deterministically by day", () => {
    const first = spotlightCard(0);
    expect(spotlightCard(0).name).toBe(first.name);
    const week = Array.from({ length: SPOTLIGHT_ROTATION.length }, (_, i) => spotlightCard(i).name);
    expect(new Set(week).size).toBe(SPOTLIGHT_ROTATION.length);
    expect(spotlightCard(SPOTLIGHT_ROTATION.length).name).toBe(first.name);
    for (const name of week) {
      expect(findCatalogCard(name)?.imageUrl, name).toBeTruthy();
    }
  });

  it("shows both starter decks with real covers and real counts", () => {
    const starters = starterShowcases();
    expect(starters.map((s) => s.id)).toEqual(STARTER_DECKS.map((d) => d.id));
    for (const starter of starters) {
      expect(starter.mainCount).toBe(40);
      expect(starter.runeCount).toBe(12);
      expect(starter.battlefieldCount).toBe(3);
      expect(starter.covers).toHaveLength(3);
      expect(starter.covers.map((c) => c.name)).toEqual([...STARTER_COVERS[starter.id]!]);
      expect(starter.name).toBe(STARTER_DECKS.find((d) => d.id === starter.id)!.name);
      expect(starter.domains.length).toBeGreaterThan(0);
    }
    expect(starters[0]!.domains).toEqual(expect.arrayContaining(["fury", "chaos"]));
    expect(starters[1]!.domains).toEqual(expect.arrayContaining(["body", "order"]));
  });

  it("builds the deck curve and preview rows from the starter itself", () => {
    const annie = STARTER_DECKS[0]!;
    const curve = deckCurve(annie);
    expect(curve).toHaveLength(8);
    expect(curve.reduce((sum, n) => sum + n, 0)).toBe(40);
    for (const n of curve) expect(n).toBeGreaterThanOrEqual(0);

    const rows = deckPreviewRows(annie);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const entry = annie.mainDeck.find((e) => e.name === row.name);
      expect(entry, row.name).toBeDefined();
      expect(row.count).toBe(entry!.count);
      expect(row.card.name).toBe(row.name);
      expect(row.card.imageUrl).toBeTruthy();
    }
  });

  it("starts each landing starter card with that starter as Player 1 (#817)", () => {
    const hrefs = STARTER_DECKS.map((deck) => starterPracticeHref(deck.id));
    expect(new Set(hrefs).size).toBe(2);
    for (const deck of STARTER_DECKS) {
      const href = starterPracticeHref(deck.id);
      const url = new URL(href, "http://x");
      expect(url.pathname).toBe("/practice");
      expect(url.searchParams.get("p1")).toBe(deck.id);
      expect(url.searchParams.get("p2")).not.toBe(deck.id);
      expect(url.searchParams.get("vs")).toBe("bot");
    }
    expect(new URL(starterPracticeHref("annie"), "http://x").searchParams.get("p2")).toBe("garen");
    expect(new URL(starterPracticeHref("garen"), "http://x").searchParams.get("p2")).toBe("annie");
  });

  it("uses archive and library cards that all exist in the catalog", () => {
    expect(archiveFeatured()).toHaveLength(6);
    expect(libraryPreview()).toHaveLength(4);
    const names = new Set(archiveFeatured().map((c) => c.name));
    expect(names.size).toBe(6);
  });
});
