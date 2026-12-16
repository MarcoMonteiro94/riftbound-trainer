/**
 * O importador secundário da RADIANCE (RAD) no Piltover Archive, sobre uma
 * resposta gravada da API pública (`fixtures/piltover-archive-rad.json`).
 * Sem rede.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  cardRulesSupport,
  catalogCardSchema,
  findCatalogCard,
  getCardCatalog,
  hasRulesScript,
  setLabel,
} from "@/lib/sim/cards";
import {
  PILTOVER_ARCHIVE_TYPES,
  buildRadianceCatalog,
  canonicalRadianceName,
  mergeRadianceCatalog,
  normalizeRadianceText,
  piltoverArchivePageSchema,
  radianceRiftboundId,
} from "../../../tools/piltover-archive";
import fixture from "./fixtures/piltover-archive-rad.json";
import { forbidNetwork } from "./no-network";

forbidNetwork();

const page = piltoverArchivePageSchema.parse(fixture);
const build = () => buildRadianceCatalog(page.data);
const card = (name: string) => {
  const found = build().cards.find((entry) => entry.name === name);
  if (found === undefined) throw new Error(`${name} not in the fixture catalog`);
  return found;
};

describe("canonicalRadianceName", () => {
  it('writes Champions and Legends printed as "Name, Title" as "Name - Title"', () => {
    expect(canonicalRadianceName("Ziggs, Short-Fused", "Unit", "Champion")).toBe(
      "Ziggs - Short-Fused",
    );
    expect(canonicalRadianceName("Ziggs, Hexplosives Expert", "Legend", null)).toBe(
      "Ziggs - Hexplosives Expert",
    );
    expect(canonicalRadianceName("Evelynn, in Control", "Unit", "Champion")).toBe(
      "Evelynn - in Control",
    );
  });

  it("keeps the commas of cards that are not Champions or Legends", () => {
    expect(canonicalRadianceName("Bilgewater Tracker", "Unit", null)).toBe("Bilgewater Tracker");
    expect(canonicalRadianceName("Heisho, Shell of the World", "Battlefield", null)).toBe(
      "Heisho, Shell of the World",
    );
  });
});

describe("normalizeRadianceText", () => {
  it("strips the errata header and maps symbols to the Riftcodex form", () => {
    expect(
      normalizeRadianceText(page.data.find((item) => item.variantNumber === "RAD-010")!.card),
    ).toEqual([
      "Ready a unit.",
      "When you play a card with Energy cost :rb_energy_7: or more, you may play this from your trash for :rb_energy_1::rb_rune_fury::rb_rune_fury:. Then banish this.",
    ]);
  });

  it("normalizes keyword casing, dashes and the equip cost", () => {
    expect(
      normalizeRadianceText({
        description:
          "[action] [SHield 2] [Quick–Draw] [tap]: [add] [rune].\n[equip 1] ([1] : Attach this.)",
        effect: "[Tank] (+2 [Might].)",
      }),
    ).toEqual([
      "[Action] [Shield 2] [Quick-Draw] :rb_exhaust:: [Add] :rb_rune_rainbow:.",
      "[Equip] :rb_energy_1: (:rb_energy_1: : Attach this.)",
      "[Tank] (+2 :rb_might:.)",
    ]);
  });

  it("keeps list items as lines and drops empty lines", () => {
    const lines = normalizeRadianceText({
      description: "Choose one –\n• Deal 4 to a unit.\n\n• Kill a gear\n• Deal 2 to a unit.",
    });
    expect(lines).toEqual([
      "Choose one –",
      "• Deal 4 to a unit.",
      "• Kill a gear",
      "• Deal 2 to a unit.",
    ]);
  });
});

describe("radianceRiftboundId", () => {
  const totals = { setTotal: 167, signatureTotal: 5 };
  it.each([
    ["RAD-001", "Standard", "rad-001-167"],
    ["RAD-023a", "Alt Art", "rad-023a-167"],
    ["RAD-168", "Overnumbered", "rad-168-167"],
    ["RAD-168*", "Overnumbered", "rad-168*-167"],
    ["RAD-R01a", "Alt Art", "rad-r01a"],
    ["RAD-SP1", "Alt Art", "rad-sp1-005"],
    ["RAD-T02", "Standard", "rad-t02"],
  ] as const)("maps %s to the Riftcodex pattern (%s)", (variantNumber, variantType, id) => {
    expect(radianceRiftboundId({ variantNumber, variantType }, totals)).toBe(id);
  });
});

describe("buildRadianceCatalog on the recorded Radiance response", () => {
  it("builds valid entries, one per canonical name, sorted", () => {
    const { cards, errors } = build();
    expect(errors).toEqual([]);
    for (const entry of cards) expect(() => catalogCardSchema.parse(entry)).not.toThrow();
    const names = cards.map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual([...names].sort());
    expect(names).toContain("Ziggs - Short-Fused");
    expect(names).toContain("Ziggs - Hexplosives Expert");
    expect(names).toContain("Bomb");
  });

  it("maps cost, Might, domains, tags and keywords", () => {
    expect(card("Bilgewater Tracker")).toMatchObject({
      type: "unit",
      supertype: null,
      domains: ["fury"],
      energyCost: 3,
      powerCount: 0,
      powerCostVerified: true,
      might: 3,
      tags: ["Bilgewater"],
      rulesText: ["When you play me, deal 1 to each of up to 2 units."],
    });
    expect(card("Ziggs - Short-Fused")).toMatchObject({
      type: "unit",
      supertype: "champion",
      domains: ["fury"],
      energyCost: 5,
      powerCount: 1,
      powerCostVerified: true,
      might: 5,
      tags: ["Ziggs", "Zaun", "Yordle"],
    });
    expect(card("Ziggs - Hexplosives Expert")).toMatchObject({
      type: "legend",
      supertype: null,
      domains: ["fury", "chaos"],
      energyCost: null,
      powerCount: 0,
      might: null,
      tags: ["Ziggs"],
    });
    expect(card("Banner of Conquest")).toMatchObject({
      type: "gear",
      energyCost: 1,
      powerCount: 1,
      might: null,
      tags: [],
    });
    expect(card("Banner of Conquest").printedKeywords).toEqual([{ name: "Deploy" }]);
    expect(card("Hexplosive Minefield")).toMatchObject({
      type: "spell",
      supertype: "signature",
      domains: ["fury", "chaos"],
      energyCost: 2,
      powerCount: 1,
      powerCostVerified: false,
      might: null,
      tags: ["Ziggs"],
    });
    expect(card("Hexplosive Minefield").printedKeywords).toEqual([{ name: "Action" }]);
    expect(card("Bomb")).toMatchObject({
      type: "gear",
      supertype: "token",
      domains: [],
      energyCost: null,
      might: null,
    });
    expect(card("Fury Rune")).toMatchObject({
      type: "rune",
      supertype: "basic",
      domains: ["fury"],
      energyCost: null,
      might: null,
      rulesText: [],
    });
  });

  it("appends the card's effect text after the description", () => {
    expect(card("Nazuman Ntofo").rulesText).toEqual([
      "[Equip] :rb_energy_1: (:rb_energy_1: : Attach this to a unit you control.)",
      "[Shield 2] (+2 while I'm the defender.)",
    ]);
    expect(card("Nazuman Ntofo").printedKeywords).toEqual([
      { name: "Equip" },
      { name: "Shield", value: 2 },
    ]);
  });

  it("groups variants into prints with the same Riftcodex id pattern and flags", () => {
    const ziggs = card("Ziggs - Hexplosives Expert").prints;
    expect(ziggs.map((print) => print.riftbound_id)).toEqual(
      expect.arrayContaining(["rad-141-167", "rad-169-167", "rad-169*-167"]),
    );
    expect(ziggs.find((print) => print.riftbound_id === "rad-169-167")).toMatchObject({
      overnumbered: true,
      signature: false,
      alternateArt: false,
    });
    expect(ziggs.find((print) => print.riftbound_id === "rad-169*-167")).toMatchObject({
      overnumbered: false,
      signature: true,
      alternateArt: false,
    });
    expect(card("Ziggs - Short-Fused").prints.map((print) => print.riftbound_id)).toEqual(
      expect.arrayContaining(["rad-023-167", "rad-023a-167"]),
    );
    expect(card("Fury Rune").prints).toEqual([
      {
        riftbound_id: "rad-r01a",
        set: "RAD",
        alternateArt: true,
        overnumbered: false,
        signature: false,
      },
    ]);
    expect(card("Ahri - Confident").prints.map((print) => print.riftbound_id)).toEqual(
      expect.arrayContaining(["rad-038-167", "rad-sp1-005"]),
    );
    expect(
      card("Ahri - Confident").prints.find((p) => p.riftbound_id === "rad-sp1-005"),
    ).toMatchObject({ alternateArt: false, overnumbered: false, signature: false });
    expect(card("Bomb").prints[0]?.riftbound_id).toBe("rad-t02");
  });

  it("skips Promo variants and keeps the main-set printings", () => {
    expect(card("Orianna - Exquisite").prints.map((print) => print.riftbound_id)).toEqual([
      "rad-042-167",
      "rad-042a-167",
    ]);
    expect(card("Ekko - Revolutionary").prints.map((print) => print.riftbound_id)).not.toContain(
      "rad-021b-167",
    );
  });

  it("rejects an unknown type", () => {
    const [item] = page.data;
    expect(piltoverArchivePageSchema.safeParse(fixture).success).toBe(true);
    const unknown = {
      ...fixture,
      data: [{ ...item, card: { ...item!.card, type: "Equipment" } }],
    };
    expect(piltoverArchivePageSchema.safeParse(unknown).success).toBe(false);
    expect(Object.keys(PILTOVER_ARCHIVE_TYPES).sort()).toEqual(
      ["Battlefield", "Gear", "Legend", "Rune", "Spell", "Unit"].sort(),
    );
  });
});

describe("mergeRadianceCatalog", () => {
  it("adds RAD printings to an existing card without changing its data or old ids", () => {
    const originalRune = getCardCatalog().find((entry) => entry.name === "Fury Rune")!;
    const existing = {
      ...originalRune,
      prints: originalRune.prints.filter((print) => print.set !== "RAD"),
    };
    const radiance = build().cards.filter((entry) => entry.name === "Fury Rune");
    const merged = mergeRadianceCatalog([existing], radiance);
    const rune = merged.find((entry) => entry.name === "Fury Rune")!;
    expect(rune).toEqual({
      ...existing,
      prints: [...existing.prints, ...radiance[0]!.prints].sort((a, b) =>
        a.riftbound_id.localeCompare(b.riftbound_id),
      ),
    });
    expect(merged.map((entry) => entry.name)).toEqual(["Fury Rune"]);
  });

  it("appends new RAD cards and keeps the list sorted by name", () => {
    const existing = [...getCardCatalog()].slice(0, 3);
    const merged = mergeRadianceCatalog(existing, build().cards);
    const names = merged.map((entry) => entry.name);
    expect(names).toEqual([...names].sort());
    expect(new Set(names).size).toBe(names.length);
    expect(merged.filter((entry) => !existing.some((old) => old.name === entry.name))).toHaveLength(
      build().cards.length,
    );
    for (const old of existing) {
      expect(merged.find((entry) => entry.name === old.name)).toEqual(old);
    }
  });

  it("never overwrites a RAD entry that came from the Riftcodex (primary source)", () => {
    const radiance = build().cards.filter((entry) => entry.name === "Ziggs - Short-Fused");
    const official = {
      ...radiance[0]!,
      imageUrl: "https://cmsassets.rgpub.io/sanity/images/official.png",
      rulesText: ["Official Riftcodex text."],
    };
    const merged = mergeRadianceCatalog([official], radiance);
    expect(merged).toEqual([official]);
  });

  it("is idempotent when run again over a catalog that already has RAD prints", () => {
    const once = mergeRadianceCatalog([], build().cards);
    const twice = mergeRadianceCatalog(once, build().cards);
    expect(twice).toEqual(once);
  });
});

describe("catalog.json with Radiance (issue #463)", () => {
  it("includes the RAD cards and keeps the six Basic Runes", () => {
    expect(setLabel("RAD")).toBe("Radiance (RAD)");
    expect(findCatalogCard("Ziggs - Short-Fused")?.prints.map((p) => p.riftbound_id)).toEqual(
      expect.arrayContaining(["rad-023-167", "rad-023a-167"]),
    );
    expect(findCatalogCard("Ziggs - Explosive")).toBeDefined();
    expect(findCatalogCard("Ziggs - Hexplosives Expert")).toBeDefined();
    expect(findCatalogCard("Bilgewater Tracker")).toBeDefined();
    expect(findCatalogCard("Hexplosive Minefield")).toBeDefined();
    expect(findCatalogCard("Bomb")?.supertype).toBe("token");
    expect(getCardCatalog().length).toBe(1095);
  });

  it("leaves every non-RAD print id exactly as it was", () => {
    const ids = getCardCatalog()
      .flatMap((entry) => entry.prints)
      .filter((print) => print.set !== "RAD")
      .map((print) => print.riftbound_id)
      .sort();
    expect(ids).toHaveLength(1304);
    const hash = createHash("sha256").update(ids.join("\n")).digest("hex");
    expect(hash).toBe("64eda0fa9b011d4f44936356a34d1fb80ae73469ba1c8b77bba17898573385ec");
  });

  it("merges RAD reprints into existing entries instead of duplicating them", () => {
    const aphelios = findCatalogCard("Aphelios - Exalted")!;
    expect(aphelios.prints.map((p) => p.riftbound_id)).toEqual(
      expect.arrayContaining(["sfd-049-221", "rad-179-167"]),
    );
    const rune = findCatalogCard("Fury Rune")!;
    expect(rune.prints.some((p) => p.riftbound_id === "rad-r01a")).toBe(true);
  });

  it("marks the scripted RAD Fury cards as having a rules script (#553)", () => {
    for (const name of ["Ziggs - Short-Fused", "Bilgewater Tracker", "Amateur Demolitionist"]) {
      const rad = findCatalogCard(name)!;
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(rad), name).toBe(true);
    }
    // The Basic Runes keep their existing script even with the RAD print.
    expect(cardRulesSupport(findCatalogCard("Fury Rune")!)).toBe(true);
  });

  it("keeps docs/dsl-coverage.md in sync with the committed catalog", async () => {
    const report = (
      await readFile(path.resolve(process.cwd(), "docs/dsl-coverage.md"), "utf8")
    ).replace(/ +/g, " ");
    expect(report).toMatch(/\| Bilgewater Tracker \| unit \| — \| — \| Yes \| Pass \|/);
    expect(report).toMatch(/\| Ziggs - Short-Fused \| unit \| .*\| Yes \| Pass \|/);
  });
});
