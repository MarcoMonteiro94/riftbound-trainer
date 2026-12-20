import { describe, expect, it } from "vitest";
import {
  cardArtChoices,
  findCatalogCard,
  getCardCatalog,
  resolveCardArtMap,
  validateCardArts,
  type CatalogCard,
  type DeckList,
} from "@/lib/sim/cards";

const card = (name: string): CatalogCard => {
  const found = findCatalogCard(name);
  if (!found) throw new Error(`missing ${name}`);
  return found;
};

describe("official printing art resolver (#1019)", () => {
  it("keeps the default printing first and resolves its official art URL", () => {
    const vi = card("Vi - Destructive");
    const choices = cardArtChoices(vi);
    expect(choices.default.printId).toBe(vi.prints[0]!.riftbound_id);
    expect(choices.default.label).toBe("Default printing");
    expect(choices.default.artUrl).toContain("/ogn/036/vi-destructive.webp");
  });

  it("lists distinct official arts for Vi - Destructive and groups reprints", () => {
    const vi = card("Vi - Destructive");
    const choices = cardArtChoices(vi);
    expect(choices.alternates.map((option) => option.printId)).toEqual([
      "pr-036a-298",
      "ven-167-166",
    ]);
    expect(choices.alternates[0]?.artUrl).toContain("/pr/036a/vi-destructive.webp");
    expect(choices.alternates[0]?.label).toBe("Alternate art");
    expect(choices.alternates[0]?.badge).toBe("Promo");
    expect(choices.alternates[1]?.label).toBe("Overnumbered");
  });

  it("explains a single-printing card (Traveling Merchant) with no alternates", () => {
    const merchant = card("Traveling Merchant");
    const choices = cardArtChoices(merchant);
    expect(choices.alternates).toEqual([]);
    expect(choices.default.number).toBe("185");
    expect(choices.default.rarity).toBe("Uncommon");
  });

  it("groups same-art promos with the default (Annie - Fiery) instead of listing them", () => {
    const annie = card("Annie - Fiery");
    expect(annie.prints.length).toBeGreaterThan(1);
    expect(cardArtChoices(annie).alternates).toEqual([]);
  });

  it("does not list all 19 Rune printings as alternate art", () => {
    const rune = card("Body Rune");
    expect(rune.prints.length).toBe(19);
    const choices = cardArtChoices(rune);
    expect(choices.alternates.length).toBeGreaterThan(0);
    expect(choices.alternates.length).toBeLessThan(10);
    expect(new Set(choices.alternates.map((option) => option.artUrl)).size).toBe(
      choices.alternates.length,
    );
  });

  it("gives every catalog print with an artUrl an https RiftHunt URL", () => {
    const prints = getCardCatalog().flatMap((entry) => entry.prints);
    const withArt = prints.filter((print) => print.artUrl !== undefined);
    expect(withArt.length).toBeGreaterThan(1500);
    for (const print of withArt) {
      expect(print.artUrl, print.riftbound_id).toMatch(/^https:\/\/images\.rifthunt\.com\//);
    }
  });
});

describe("deck alt art validation (#1019)", () => {
  const list: DeckList = {
    legend: "Annie - Dark Child",
    champion: "Annie - Fiery",
    mainDeck: [
      { name: "Vi - Destructive", count: 1 },
      { name: "Traveling Merchant", count: 1 },
    ],
    runes: [{ name: "Fury Rune", count: 12 }],
    battlefields: ["Void Gate"],
  };
  const catalog = getCardCatalog();

  it("accepts official alternate prints and strips the default print", () => {
    const result = validateCardArts(
      { "Vi - Destructive": "pr-036a-298", "Traveling Merchant": "ogn-185-298" },
      list,
      catalog,
    );
    expect(result).toEqual({
      ok: true,
      cardArts: { "Vi - Destructive": "pr-036a-298" },
      changed: true,
    });
  });

  it("rejects cards outside the deck and printings that are not official for the card", () => {
    expect(validateCardArts({ "Traveling Merchant": "pr-036a-298" }, list, catalog)).toEqual({
      ok: false,
      error: "pr-036a-298 is not an official printing of Traveling Merchant.",
    });
    expect(validateCardArts({ "Garen - Rugged": "ogn-036-298" }, list, catalog)).toEqual({
      ok: false,
      error: "Garen - Rugged is not in this deck.",
    });
    expect(validateCardArts({ "Vi - Destructive": "../../x.png" }, list, catalog)).toEqual({
      ok: false,
      error: "../../x.png is not an official printing of Vi - Destructive.",
    });
    expect(validateCardArts("bad", list, catalog)).toEqual({
      ok: false,
      error: "Invalid alternate art selection.",
    });
  });

  it("resolves a validated map to official URLs and ignores unknown entries", () => {
    const resolved = resolveCardArtMap(
      {
        "Vi - Destructive": "pr-036a-298",
        "Traveling Merchant": "nope",
        Unknown: "x",
      },
      catalog,
    );
    expect(resolved["Vi - Destructive"]).toContain("/pr/036a/vi-destructive.webp");
    expect(resolved["Traveling Merchant"]).toBeUndefined();
    expect(resolved.Unknown).toBeUndefined();
  });
});
