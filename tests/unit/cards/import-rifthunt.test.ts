/**
 * The single-source catalog importer (RiftHunt) on a recorded sample of
 * `/bulk/cards` and `/cards/search`. No network.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CARD_OVERRIDES,
  cardRulesSupport,
  catalogCardSchema,
  findCatalogCard,
  getCardCatalog,
  hasRulesScript,
  setLabel,
} from "@/lib/sim/cards";
import {
  canonicalName,
  catalogDomains,
  parsePrintedKeywords,
  parseRulesText,
} from "../../../tools/catalog-text";
import {
  buildRiftHuntCatalog,
  rifthuntBulkCardSchema,
  rifthuntCardSchema,
} from "../../../tools/rifthunt";
import fixture from "./fixtures/rifthunt-catalog.json";
import { forbidNetwork } from "./no-network";

forbidNetwork();

const bulk = fixture.bulk.map((card) => rifthuntBulkCardSchema.parse(card));
const search = fixture.search.map((card) => rifthuntCardSchema.parse(card));
const build = (overrides = CARD_OVERRIDES) => buildRiftHuntCatalog(bulk, search, overrides);
const card = (name: string) => {
  const found = build().cards.find((entry) => entry.name === name);
  if (found === undefined) throw new Error(`${name} not in the fixture catalog`);
  return found;
};

describe("canonicalName", () => {
  it("drops printing suffixes", () => {
    expect(canonicalName("Jinx - Rebel (Alternate Art)")).toBe("Jinx - Rebel");
    expect(canonicalName("Master Yi - Wuju Master (Overnumbered)")).toBe("Master Yi - Wuju Master");
    expect(canonicalName("Recruit (271) // Buff")).toBe("Recruit // Buff");
    expect(canonicalName("Recruit (DE)")).toBe("Recruit (DE)");
  });

  it('writes Champions and Legends printed as "Name, Title" as "Name - Title"', () => {
    expect(canonicalName("Jinx, Demolitionist", "Champion")).toBe("Jinx - Demolitionist");
    expect(canonicalName("Ziggs, Short-Fused", "Champion")).toBe("Ziggs - Short-Fused");
    expect(canonicalName("Ziggs, Hexplosives Expert", null, "legend")).toBe(
      "Ziggs - Hexplosives Expert",
    );
    expect(canonicalName("Allay, Eager Admirer")).toBe("Allay, Eager Admirer");
  });

  it('strips a tag glued to the name ("Yordle, Kennen - Heart of the Tempest")', () => {
    expect(canonicalName("Yordle, Kennen - Heart of the Tempest", null, "legend")).toBe(
      "Kennen - Heart of the Tempest",
    );
  });
});

describe("rules text", () => {
  it("splits plain text on newlines and decodes entities", () => {
    expect(parseRulesText("Line one\nLine two &amp; more\n\nLine three")).toEqual([
      "Line one",
      "Line two & more",
      "Line three",
    ]);
  });

  it("also handles HTML breaks and list items", () => {
    expect(
      parseRulesText(
        "<p>[Reaction] (Play any time.)<br />Choose one —</p><ul><li>Draw 1.</li></ul>",
      ),
    ).toEqual(["[Reaction] (Play any time.)", "Choose one —", "• Draw 1."]);
  });

  it("reads the keywords at the start of a line, with their number", () => {
    expect(parsePrintedKeywords(["[Assault 2] (+2 :rb_might:.)", "[Level 6][>] Draw."])).toEqual([
      { name: "Assault", value: 2 },
      { name: "Level", value: 6 },
    ]);
    expect(parsePrintedKeywords(["[Action][>] Draw 1."])).toEqual([]);
    // Ekko - Revolutionary: the Action it prints is a keyword of the card (it is replayed from the board).
    expect(
      parsePrintedKeywords([
        "[Assault] (+1 :rb_might: while I'm an attacker.)",
        "[Action][>] Discard 1, :rb_energy_1::rb_rune_fury:: Banish me, then play me to your base, ignoring my cost.",
      ]),
    ).toEqual([{ name: "Assault" }, { name: "Action" }]);
    expect(parsePrintedKeywords(["[Stun] an enemy unit.", "my [Assault]"])).toEqual([]);
  });

  it("reads keywords printed without brackets at the start of a line", () => {
    expect(
      parsePrintedKeywords([
        "Equip :rb_rune_body: (:rb_rune_body:: Attach this to a unit you control.)",
      ]),
    ).toEqual([{ name: "Equip" }]);
    expect(
      parsePrintedKeywords([
        "Equip :rb_energy_1: (:rb_energy_1:: Attach this to a unit you control.)",
        "[Shield 2] (+2 :rb_might: while I'm a defender.)",
      ]),
    ).toEqual([{ name: "Equip" }, { name: "Shield", value: 2 }]);
    expect(
      parsePrintedKeywords([
        "Hidden (Hide now for :rb_rune_rainbow: to react with later for :rb_energy_0:.)",
      ]),
    ).toEqual([{ name: "Hidden" }]);
    expect(parsePrintedKeywords(["Ganking (I can move from battlefield to battlefield.)"])).toEqual(
      [{ name: "Ganking" }],
    );
  });

  it("does not read a bracketed keyword used as a cost phrase as a keyword of the card", () => {
    expect(
      parsePrintedKeywords([
        "[Empower] costs of your units here cost :rb_energy_1: or :rb_rune_rainbow: less.",
      ]),
    ).toEqual([]);
  });
});

describe("buildRiftHuntCatalog on the recorded sample", () => {
  it("builds valid entries, one per canonical name, sorted", () => {
    const { cards, errors } = build();
    // The updated sample covers every legacy alias source, including the RFTB ones (#888).
    expect(errors).toEqual([]);
    for (const entry of cards) expect(() => catalogCardSchema.parse(entry)).not.toThrow();
    const names = cards.map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual([...names].sort());
    expect(names).toContain("Ziggs - Short-Fused");
    expect(names).toContain("Ziggs - Hexplosives Expert");
    expect(names).toContain("Jinx - Demolitionist");
  });

  it("maps cost, Might, domains, tags, text and image from the source", () => {
    expect(card("Jinx - Demolitionist")).toMatchObject({
      type: "unit",
      supertype: "champion",
      domains: ["fury"],
      energyCost: 3,
      powerCount: 1,
      powerCostVerified: true,
      might: 4,
      tags: ["Jinx", "Zaun"],
    });
    expect(card("Ziggs - Short-Fused")).toMatchObject({
      type: "unit",
      supertype: "champion",
      domains: ["fury"],
      energyCost: 5,
      powerCount: 1,
      might: 5,
    });
    expect(card("Ziggs - Hexplosives Expert")).toMatchObject({
      type: "legend",
      supertype: null,
      domains: ["fury", "chaos"],
      energyCost: null,
      might: null,
    });
    expect(card("Hexplosive Minefield")).toMatchObject({
      type: "spell",
      supertype: "signature",
      domains: ["fury", "chaos"],
      energyCost: 2,
      powerCount: 1,
      powerCostVerified: false,
    });
    expect(card("Neeko - Blending In")).toMatchObject({
      type: "unit",
      supertype: "champion",
      domains: [],
      energyCost: 6,
      powerCount: 1,
      powerCostVerified: false,
    });
    expect(card("Amateur Demolitionist").rulesText).toEqual([
      "When you play me, play a Bomb gear token to a battlefield. (It has [Deploy]. When it dies, deal 2 to an enemy there and kill your other Bombs there.)",
    ]);
    expect(card("Jinx - Demolitionist").imageUrl).toMatch(
      /^https:\/\/images\.rifthunt\.com\/cards\/large\//,
    );
  });

  it("splits the source's printed lines and includes equipment effects", () => {
    expect(card("Ziggs - Short-Fused").rulesText).toHaveLength(2);
    expect(card("Ziggs - Short-Fused").rulesText[1]).toContain("Abilities of friendly gear");
    expect(card("Blade of the Exile").rulesText).toHaveLength(2);
    expect(card("Blade of the Exile").printedKeywords).toEqual([
      { name: "Equip" },
      { name: "Ganking" },
    ]);
  });

  it("groups printings into prints with the source flags and legacy ids", () => {
    expect(card("Ziggs - Short-Fused").prints.map((p) => p.riftbound_id)).toEqual(
      expect.arrayContaining(["rad-023-167", "rad-023a-167"]),
    );
    expect(card("Ziggs - Hexplosives Expert").prints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ riftbound_id: "rad-169-167", overnumbered: true }),
        expect.objectContaining({ riftbound_id: "rad-169*-167", signature: true }),
      ]),
    );
    expect(card("Jinx - Demolitionist").prints.map((p) => p.riftbound_id)).toEqual([
      "ogn-030-298",
      "ogn-030a-298",
      "ven-168-166",
    ]);
    expect(card("Fury Rune").prints.map((p) => p.riftbound_id)).toEqual([
      "ogn-007b-298",
      "rad-r01",
      "opp-007b-298",
      "rad-r01a",
    ]);
    expect(card("Aspirant's Climb").prints.map((p) => p.riftbound_id)).toEqual([
      "pr-276a-298",
      "rftb-276a-298",
      "rwb-276a-298",
    ]);
    expect(card("Teemo - Swift Scout").prints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ riftbound_id: "rftb-263a-298", set: "RFTB" }),
        expect.objectContaining({ riftbound_id: "rwb-263a-298", set: "RWB" }),
        expect.objectContaining({ riftbound_id: "pr-263a-298", alternateArt: true }),
      ]),
    );
    expect(card("Jinx - Rebel").prints.map((p) => p.riftbound_id)).toEqual(
      expect.arrayContaining(["pr-202-298", "pr-202b-298"]),
    );
    expect(card("Viktor - Leader").prints.map((p) => p.riftbound_id)).toEqual(
      expect.arrayContaining(["pr-246a-298", "pr-246b-298"]),
    );
  });

  it("keeps the existing token card names and merges their source printings", () => {
    expect(card("Recruit // Buff").prints.map((p) => p.riftbound_id)).toEqual([
      "ogn-271-298",
      "ogn-272-298",
      "ogn-273-298",
      "ven-t04",
    ]);
    expect(card("Sprite // Buff").prints.map((p) => p.riftbound_id)).toEqual([
      "ogn-274-298",
      "unl-t07",
    ]);
    expect(card("Gold // Buff").prints.map((p) => p.riftbound_id)).toEqual([
      "rad-t05b",
      "sfd-t03",
      "unl-t05",
    ]);
    expect(card("Bomb").prints.map((p) => p.riftbound_id)).toEqual(["rad-t02"]);
  });

  it("collapses the Metal/Top 8/Champion promo printings that repeat a riftbound id", () => {
    expect(
      card("Annie - Dark Child").prints.filter((p) => p.riftbound_id === "opp-017-024"),
    ).toHaveLength(1);
  });

  it("imports other missing collections and the new token cards", () => {
    expect(card("Backwoods Ascetic").prints[0]?.set).toBe("LGC");
    expect(card("Conflicted Conscript").prints[0]?.set).toBe("LGC");
    expect(card("Scrap").prints[0]?.riftbound_id).toBe("lgc-t06");
    expect(card("Bomb // Gold").prints[0]?.riftbound_id).toBe("rad-t02g");
  });

  it("applies rulesText and powerCost overrides", () => {
    const drive = build({
      powerCost: {},
      textSource: {},
      rulesText: {
        "The Zero Drive": ["[Equip] :rb_energy_1::rb_rune_mind:", "[Deathknell] — Banish me."],
      },
    }).cards.find((entry) => entry.name === "The Zero Drive")!;
    expect(drive.rulesText).toEqual([
      "[Equip] :rb_energy_1::rb_rune_mind:",
      "[Deathknell] — Banish me.",
    ]);
    expect(drive.printedKeywords).toEqual([{ name: "Equip" }, { name: "Deathknell" }]);
  });

  it("filters Colorless out of the catalog domains", () => {
    expect(catalogDomains(["Colorless"])).toEqual([]);
    expect(catalogDomains(["Fury", "Chaos", "Colorless"])).toEqual(["fury", "chaos"]);
  });

  it("rejects an unknown type and reports a search row missing for a bulk printing", () => {
    const [item] = fixture.search;
    expect(rifthuntCardSchema.safeParse(item).success).toBe(true);
    expect(rifthuntBulkCardSchema.safeParse(fixture.bulk[0]).success).toBe(true);
    expect(
      rifthuntBulkCardSchema.safeParse({ ...fixture.bulk[0], type: "Equipment" }).success,
    ).toBe(false);
    const missing = buildRiftHuntCatalog(bulk, search.slice(1), {});
    expect(missing.errors[0]).toContain("no RiftHunt card object");
  });
});

describe("catalog.json from RiftHunt (issue #463 single source)", () => {
  it("includes RAD, Ziggs, all 14 sets and the missing collections", () => {
    expect(getCardCatalog().length).toBe(1121);
    expect(setLabel("RAD")).toBe("Radiance (RAD)");
    expect(setLabel("LGC")).toBe("Legacy (LGC)");
    expect(setLabel("KDA")).toBe("Riftbound x K/DA: Couture Collection (KDA)");
    expect(setLabel("RFTB")).toBe("Riftbound Bundles (RFTB)");
    const sets = new Set(getCardCatalog().flatMap((card) => card.prints.map((p) => p.set)));
    expect([...sets].sort()).toEqual([
      "GRFT",
      "JDG",
      "KDA",
      "LGC",
      "OGN",
      "OGS",
      "OPP",
      "PR",
      "RAD",
      "RFTB",
      "RWB",
      "SFD",
      "SGN",
      "UNL",
      "VEN",
    ]);
    expect(findCatalogCard("Ziggs - Short-Fused")?.prints.map((p) => p.riftbound_id)).toEqual(
      expect.arrayContaining(["rad-023-167", "rad-023a-167"]),
    );
    expect(findCatalogCard("Ziggs - Explosive")).toBeDefined();
    expect(findCatalogCard("Ziggs - Hexplosives Expert")).toBeDefined();
    expect(findCatalogCard("Bilgewater Tracker")).toBeDefined();
    expect(findCatalogCard("Backwoods Ascetic")).toBeDefined();
    expect(findCatalogCard("Conflicted Conscript")).toBeDefined();
  });

  it("applies the unitGear override as a Gear with printed Might and the unitGear flag", () => {
    const overrides = { ...CARD_OVERRIDES } as typeof CARD_OVERRIDES & {
      unitGear?: Record<string, boolean>;
    };
    const current = overrides.unitGear ?? {};
    overrides.unitGear = { ...current, "Backwoods Ascetic": true };
    const forced = buildRiftHuntCatalog(bulk, search, overrides);
    const card = forced.cards.find((entry) => entry.name === "Backwoods Ascetic") as
      (typeof forced.cards)[number] | undefined;
    const withFlag = card as (typeof card & { readonly unitGear?: boolean }) | undefined;
    expect(withFlag).toBeDefined();
    expect(withFlag!.type).toBe("gear");
    expect(withFlag!.unitGear).toBe(true);
    expect(withFlag!.might).not.toBeNull();
  });

  it("imports the RFTB bundle prints and keeps the legacy pr/rwb print ids", () => {
    for (const [name, id] of [
      ["Teemo - Swift Scout", "rftb-263a-298"],
      ["Bandle Tree", "rftb-278a-298"],
      ["The Grand Plaza", "rftb-293a-298"],
      ["Aspirant's Climb", "rftb-276a-298"],
    ] as const) {
      const entry = findCatalogCard(name);
      expect(entry, name).toBeDefined();
      expect(entry!.prints, name).toEqual(
        expect.arrayContaining([expect.objectContaining({ riftbound_id: id, set: "RFTB" })]),
      );
    }
    expect(findCatalogCard("The Grand Plaza")!.prints.map((p) => p.riftbound_id)).toEqual(
      expect.arrayContaining(["pr-293a-298", "rwb-293a-298", "rftb-293a-298"]),
    );
  });

  it("keeps every existing card name and print id", () => {
    for (const [name, ids] of [
      ["Jinx - Demolitionist", ["ogn-030-298", "ogn-030a-298", "ven-168-166"]],
      ["Jinx - Rebel", ["ogn-202-298", "ogn-202a-298", "opp-202-298", "pr-202-298"]],
      ["Fury Rune", ["ogn-007-298", "ogn-007a-298", "opp-007b-298", "ven-r01"]],
      ["Recruit // Buff", ["ogn-271-298", "ogn-272-298", "ogn-273-298"]],
      ["Sprite // Buff", ["ogn-274-298"]],
      ["Gold // Buff", ["sfd-t03"]],
      ["Aspirant's Climb", ["ogn-276-298", "pr-276a-298"]],
    ] as const) {
      const entry = findCatalogCard(name);
      expect(entry, name).toBeDefined();
      expect(
        entry!.prints.map((p) => p.riftbound_id),
        name,
      ).toEqual(expect.arrayContaining([...ids]));
    }
  });

  it("uses the RiftHunt large images for every card", () => {
    for (const card of getCardCatalog()) {
      expect(card.imageUrl, card.name).toMatch(/^https:\/\/images\.rifthunt\.com\/cards\/large\//);
    }
  });

  it("scripts the cards that were left without rules script (#589)", () => {
    for (const name of [
      "Journey to the Freljord",
      "Lux - Light of Demacia",
      "Tryndamere - Wrathful",
    ]) {
      expect(hasRulesScript(name), name).toBe(true);
    }
    expect(cardRulesSupport(findCatalogCard("Fury Rune")!)).toBe(true);
    expect(cardRulesSupport(findCatalogCard("Incinerate")!)).toBe(true);
  });

  it("keeps docs/dsl-coverage.md in sync with the committed catalog", async () => {
    const report = (
      await readFile(path.resolve(process.cwd(), "docs/dsl-coverage.md"), "utf8")
    ).replace(/ +/g, " ");
    expect(report).toMatch(/\| Lux - Light of Demacia \| legend \| — \| — \| Yes \| Pass \|/);
    expect(report).toMatch(/\| Baron Pit \| battlefield \| — \| — \| Yes \| Pass \|/);
    expect(report).toMatch(/\| Backwoods Ascetic \| unit \| .*\| Yes \| Pass \|/);
  });
});
