/**
 * The importer on a recorded page (`fixtures/riftcodex-page.json`: real
 * `GET /cards` items saved on 2026-12-12). No network.
 */
import { describe, expect, it } from "vitest";
import { CARD_TYPES } from "@/lib/sim/engine";
import { catalogCardSchema } from "@/lib/sim/cards";
import {
  RIFTCODEX_TYPES,
  buildCatalog,
  canonicalName,
  parsePrintedKeywords,
  parseRulesText,
  riftcodexCardSchema,
  riftcodexPageSchema,
  type RiftcodexCard,
} from "../../../tools/riftcodex";
import pageJson from "./fixtures/riftcodex-page.json";
import { forbidNetwork } from "./no-network";

forbidNetwork();

const page = riftcodexPageSchema.parse(pageJson);
const AZIR = { "Azir - Emperor of the Sands": "sfd-197-221" };

function build(textSource: Record<string, string> = AZIR) {
  return buildCatalog(page.items, { textSource });
}

function card(name: string) {
  const found = build().cards.find((entry) => entry.name === name);
  if (found === undefined) throw new Error(`${name} not in the fixture catalog`);
  return found;
}

describe("canonicalName", () => {
  it("drops the printing suffixes", () => {
    expect(canonicalName("Jinx - Rebel (Alternate Art)")).toBe("Jinx - Rebel");
    expect(canonicalName("Master Yi - Wuju Master (Overnumbered)")).toBe("Master Yi - Wuju Master");
    expect(canonicalName("Azir - Emperor of the Sands (Metal)")).toBe(
      "Azir - Emperor of the Sands",
    );
    expect(canonicalName("Recruit (271) // Buff")).toBe("Recruit // Buff");
    expect(canonicalName("Jinx - Rebel")).toBe("Jinx - Rebel");
  });

  it('writes a Champion printed as "Name, Title" (VEN) as "Name - Title"', () => {
    expect(canonicalName("Jinx, Demolitionist", "Champion")).toBe("Jinx - Demolitionist");
    expect(canonicalName("Allay, Eager Admirer", null)).toBe("Allay, Eager Admirer");
  });
});

describe("parseRulesText", () => {
  it("splits on <br />, decodes entities and keeps list items as lines", () => {
    expect(
      parseRulesText(
        "<p>[Reaction] (Play any time.)<br />Choose one —</p><ul><li>Counter a spell.</li><li>Draw 1.</li></ul>",
      ),
    ).toEqual(["[Reaction] (Play any time.)", "Choose one —", "• Counter a spell.", "• Draw 1."]);
    expect(parseRulesText("<p>[Deathknell][&gt;] Draw 1. &quot;Hi&quot;</p>")).toEqual([
      '[Deathknell][>] Draw 1. "Hi"',
    ]);
  });

  it("treats [NO TEXT] and an empty text as no lines", () => {
    expect(parseRulesText("<p>[NO TEXT]</p>")).toEqual([]);
    expect(parseRulesText("")).toEqual([]);
    expect(parseRulesText(null)).toEqual([]);
  });
});

describe("parsePrintedKeywords", () => {
  it("reads the keywords at the start of a line, with their number", () => {
    expect(
      parsePrintedKeywords(["[Assault 2] (+2 :rb_might:.)", "[Assault]", "[Level 6][>] Draw."]),
    ).toEqual([{ name: "Assault", value: 2 }, { name: "Assault" }, { name: "Level", value: 6 }]);
  });

  it("reads several keywords printed on one line", () => {
    expect(parsePrintedKeywords(["[Assault 2], [Shield 2] (+2 :rb_might:.)"])).toEqual([
      { name: "Assault", value: 2 },
      { name: "Shield", value: 2 },
    ]);
    expect(parsePrintedKeywords(["[Empowered][>][>>][Deathknell][>] Draw 1."])).toEqual([
      { name: "Empowered" },
    ]);
  });

  it("ignores bracketed terms, references inside a sentence and list items", () => {
    expect(
      parsePrintedKeywords([
        "[Stun] an enemy unit.",
        "When I attack, deal damage equal to my [Assault].",
        "• [Ganking]",
        "[Burn 2]",
      ]),
    ).toEqual([]);
  });

  it("does not take [Action][>] as the card's timing: it times one ability", () => {
    expect(parsePrintedKeywords(["[Action][>] Draw 1.", "[Reaction][>] Kill this."])).toEqual([]);
    expect(parsePrintedKeywords(["[Action] (Play on your turn or in showdowns.)"])).toEqual([
      { name: "Action" },
    ]);
  });
});

describe("buildCatalog on the recorded page", () => {
  it("builds valid entries, one per canonical name, sorted", () => {
    const { cards, errors } = build();
    expect(errors).toEqual([]);
    for (const entry of cards) expect(() => catalogCardSchema.parse(entry)).not.toThrow();
    const names = cards.map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual([...names].sort());
    expect(names).toContain("Recruit // Buff");
  });

  it("groups the printings of Jinx - Rebel", () => {
    expect(card("Jinx - Rebel").prints.map((print) => print.riftbound_id)).toEqual([
      "ogn-202-298",
      "ogn-202a-298",
      "opp-202-298",
      "pr-202-298",
    ]);
  });

  it("follows the standard printing, which carries the reminder text", () => {
    const rengar = card("Rengar - Unseen");
    expect(rengar.rulesText[0]).toBe(
      "[Accelerate] (You may pay :rb_energy_1::rb_rune_fury: as an additional cost to have me enter ready.)",
    );
    expect(rengar.printedKeywords).toEqual([
      { name: "Accelerate" },
      { name: "Assault", value: 2 },
      { name: "Deflect" },
      { name: "Ganking" },
    ]);
    expect(card("Lucian - Gunslinger").rulesText).toHaveLength(2);
  });

  it("maps cost, Might and domains, keeping the printed cost", () => {
    expect(card("Jinx - Rebel")).toMatchObject({
      type: "unit",
      supertype: "champion",
      domains: ["chaos"],
      energyCost: 5,
      powerCount: 1,
      powerCostVerified: true,
      might: 5,
    });
    expect(card("Fury Rune")).toMatchObject({
      type: "rune",
      supertype: "basic",
      energyCost: null,
      might: null,
      rulesText: [],
    });
    expect(card("Daisy!").powerCostVerified).toBe(false);
  });

  it('merges a VEN Champion printed as "Name, Title" with its other printings', () => {
    const names = build().cards.map((entry) => entry.name);
    expect(names).not.toContain("Jinx, Demolitionist");
    expect(card("Jinx - Demolitionist").prints.map((print) => print.riftbound_id)).toEqual([
      "ogn-030-298",
      "ogn-030a-298",
      "ven-168-166",
    ]);
  });

  it("merges names that share a riftbound_id, keeping the champion's name", () => {
    const names = build().cards.map((entry) => entry.name);
    expect(names).not.toContain("Rogue Assassin");
    expect(card("Akali - Rogue Assassin").prints.map((print) => print.riftbound_id)).toEqual([
      "ven-139-166",
      "ven-189-166",
    ]);
  });

  it("keeps one print per riftbound_id, joining the flags of repeated rows", () => {
    const jinx = card("Jinx - Demolitionist").prints.find(
      (print) => print.riftbound_id === "ven-168-166",
    );
    expect(jinx?.overnumbered).toBe(true);
    expect(
      card("Fury Rune").prints.filter((print) => print.riftbound_id === "ven-r01"),
    ).toHaveLength(1);
  });

  it("lists printings that disagree on text as an error", () => {
    const { cards, errors } = build({});
    expect(cards.map((entry) => entry.name)).not.toContain("Azir - Emperor of the Sands");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("Azir - Emperor of the Sands");
    expect(errors[0]).toContain("sfd-247-221");
  });

  it("follows the printing textSource names", () => {
    expect(card("Azir - Emperor of the Sands").rulesText[0]).toBe(
      "Your Sand Soldiers have [Weaponmaster].",
    );
  });

  it("reports a stale or unknown textSource", () => {
    expect(build({ ...AZIR, "Jinx - Rebel": "ogn-202-298" }).errors).toEqual([
      expect.stringContaining("Jinx - Rebel: textSource is set but the printings agree"),
    ]);
    expect(build({ "Azir - Emperor of the Sands": "xxx-1-1" }).errors[0]).toContain(
      "not one of its printings",
    );
    expect(build({ ...AZIR, "No Such Card": "x" }).errors).toEqual([
      expect.stringContaining("No Such Card"),
    ]);
  });

  it("applies a rulesText override and recomputes its printed keywords", () => {
    const { cards, errors } = buildCatalog(page.items, {
      textSource: AZIR,
      rulesText: { "Lucian - Gunslinger": ["[Deathknell] Custom text."] },
    });
    expect(errors).toEqual([]);
    const lucian = cards.find((entry) => entry.name === "Lucian - Gunslinger");
    expect(lucian?.rulesText).toEqual(["[Deathknell] Custom text."]);
    expect(lucian?.printedKeywords).toEqual([{ name: "Deathknell" }]);
  });

  it("reports a rulesText override for a card not in the data", () => {
    const { errors } = buildCatalog(page.items, {
      textSource: AZIR,
      rulesText: { "No Such Card": ["Draw 1."] },
    });
    expect(errors).toEqual([expect.stringContaining("No Such Card: rulesText")]);
  });

  it("treats a cost difference between printings as a conflict", () => {
    const [jinx, ...rest] = page.items.filter((item) => item.name === "Jinx - Rebel");
    const cheaper: RiftcodexCard = {
      ...(jinx as RiftcodexCard),
      attributes: { ...(jinx as RiftcodexCard).attributes, energy: 4 },
    };
    const { errors } = buildCatalog([cheaper, ...rest], { textSource: {} });
    expect(errors[0]).toContain("Jinx - Rebel");
  });
});

describe("card types", () => {
  it("maps the 6 API types onto the engine CardType", () => {
    expect(Object.keys(RIFTCODEX_TYPES).sort()).toEqual(
      ["Battlefield", "Gear", "Legend", "Rune", "Spell", "Unit"].sort(),
    );
    expect(Object.values(RIFTCODEX_TYPES).sort()).toEqual([...CARD_TYPES].sort());
  });

  it("fails the parse on an unknown type", () => {
    const [item] = page.items;
    const unknown = {
      ...item,
      classification: { ...item?.classification, type: "Equipment" },
    };
    expect(riftcodexCardSchema.safeParse(item).success).toBe(true);
    expect(riftcodexCardSchema.safeParse(unknown).success).toBe(false);
    expect(
      catalogCardSchema.safeParse({ ...card("Jinx - Rebel"), type: "equipment" }).success,
    ).toBe(false);
  });

  it("takes the image URL of the printing the entry follows", () => {
    const jinx = page.items.filter((item) => item.name.startsWith("Jinx - Rebel"));
    const standard = jinx.find((item) => item.name === "Jinx - Rebel");
    expect(standard?.media?.image_url).toMatch(/^https:/);
    expect(card("Jinx - Rebel").imageUrl).toBe(standard?.media?.image_url);
  });

  it("falls back to another printing's image, and to null when none has one", () => {
    const items = page.items.map((item) => ({ ...item, media: { image_url: null } }));
    const [first] = items;
    const withArt = items.map((item) =>
      item === first
        ? { ...item, media: { image_url: "https://cmsassets.rgpub.io/sanity/images/a.png" } }
        : item,
    );
    const name = canonicalName(first!.name, first!.classification.supertype);
    const none = buildCatalog(items, { textSource: AZIR }).cards.find((c) => c.name === name);
    const some = buildCatalog(withArt, { textSource: AZIR }).cards.find((c) => c.name === name);
    expect(none?.imageUrl).toBeNull();
    expect(some?.imageUrl).toBe("https://cmsassets.rgpub.io/sanity/images/a.png");
  });

  it("ignores a non-https image URL", () => {
    const items = page.items.map((item) => ({
      ...item,
      media: { image_url: "http://x.test/a.png" },
    }));
    expect(buildCatalog(items, { textSource: AZIR }).cards.every((c) => c.imageUrl === null)).toBe(
      true,
    );
  });
});
