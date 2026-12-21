import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  getCardCatalog,
  CARD_OVERRIDES,
  cardIdOf,
  catalogCardSchema,
  findCatalogCard,
} from "@/lib/sim/cards";
import catalogJson from "@/lib/sim/cards/data/catalog.json";
import { forbidNetwork } from "./no-network";

forbidNetwork();

describe("catalog.json (versioned snapshot)", () => {
  it("parses with z.array(catalogCardSchema)", () => {
    expect(() => z.array(catalogCardSchema).parse(catalogJson)).not.toThrow();
    expect(getCardCatalog().length).toBeGreaterThan(900);
  });

  it("gives every card the https URL of its official image", () => {
    for (const card of getCardCatalog()) {
      // Every card image comes from the single catalog source (RiftHunt) at its
      // large render size, and the UI downsizes it per context.
      expect(card.imageUrl, card.name).toMatch(/^https:\/\/images\.rifthunt\.com\/cards\/large\//);
    }
  });

  it("has one entry per canonical name, sorted by name", () => {
    const names = getCardCatalog().map((card) => card.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual([...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    expect(names.some((name) => /\((Alternate Art|Overnumbered|Signature)\)/.test(name))).toBe(
      false,
    );
  });

  it('merges a Champion reprinted as "Name, Title" into its "Name - Title" entry', () => {
    expect(findCatalogCard("Jinx, Demolitionist")).toBeUndefined();
    const ids = findCatalogCard("Jinx - Demolitionist")?.prints.map((print) => print.riftbound_id);
    expect(ids).toEqual(expect.arrayContaining(["ogn-030-298", "ven-168-166"]));
  });

  it("lists each printing (riftbound_id) in one entry only", () => {
    const ids = getCardCatalog().flatMap((card) => card.prints.map((print) => print.riftbound_id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every card a distinct definition id", () => {
    const ids = getCardCatalog().map((card) => cardIdOf(card.name));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("lists Jinx - Rebel once, with its printings", () => {
    expect(getCardCatalog().filter((card) => card.name === "Jinx - Rebel")).toHaveLength(1);
    const ids = findCatalogCard("Jinx - Rebel")?.prints.map((print) => print.riftbound_id);
    expect(ids).toEqual(expect.arrayContaining(["ogn-202-298", "pr-202-298", "opp-202-298"]));
  });

  it("extracts the printed keywords of Rengar - Unseen", () => {
    const keywords = findCatalogCard("Rengar - Unseen")?.printedKeywords;
    expect(keywords).toEqual(
      expect.arrayContaining([
        { name: "Assault", value: 2 },
        { name: "Accelerate" },
        { name: "Deflect" },
        { name: "Ganking" },
      ]),
    );
  });

  it("extracts keywords printed without brackets and skips the Empower cost phrase (#883)", () => {
    const keywords = (name: string) =>
      findCatalogCard(name)?.printedKeywords.map((keyword) => keyword.name);
    expect(keywords("Jagged Cutlass")).toEqual(["Equip"]);
    expect(keywords("Nazuman Ntofo")).toEqual(expect.arrayContaining(["Equip", "Shield"]));
    expect(keywords("Windsinger")).toEqual(["Hidden"]);
    expect(keywords("Laurent Bladekeeper")).toEqual(["Ganking"]);
    expect(keywords("Risen Altar")).not.toContain("Empower");
  });

  it("leaves a keyword printed without a number with no value", () => {
    const assault = findCatalogCard("Lucian - Gunslinger")?.printedKeywords.find(
      (keyword) => keyword.name === "Assault",
    );
    expect(assault).toEqual({ name: "Assault" });
    expect(assault).not.toHaveProperty("value");
  });

  it("splits the rules text of Lucian - Gunslinger on <br />", () => {
    expect(findCatalogCard("Lucian - Gunslinger")?.rulesText).toEqual([
      "[Assault] (+1 :rb_might: while I'm an attacker.)",
      "When I attack, deal damage equal to my [Assault] to an enemy unit here.",
    ]);
  });

  it("only has the six Basic Runes as runes (164.1)", () => {
    const runes = getCardCatalog().filter((card) => card.type === "rune");
    expect(runes.map((card) => card.name).sort()).toEqual([
      "Body Rune",
      "Calm Rune",
      "Chaos Rune",
      "Fury Rune",
      "Mind Rune",
      "Order Rune",
    ]);
    expect(runes.every((card) => card.supertype === "basic")).toBe(true);
  });

  it("marks the Power cost unverified exactly on cards with several domains and Power", () => {
    for (const card of getCardCatalog()) {
      const expected = card.powerCount === 0 || card.domains.length === 1;
      expect(card.powerCostVerified, card.name).toBe(expected);
    }
  });

  it("has overrides only for cards in the catalog", () => {
    for (const [name, cost] of Object.entries(CARD_OVERRIDES.powerCost)) {
      const card = findCatalogCard(name);
      expect(card, name).toBeDefined();
      expect(card?.powerCostVerified, name).toBe(false);
      expect(cost).toHaveLength(card?.powerCount ?? -1);
    }
    for (const name of Object.keys(CARD_OVERRIDES.textSource)) {
      expect(findCatalogCard(name), name).toBeDefined();
    }
    for (const name of Object.keys(CARD_OVERRIDES.rulesText ?? {})) {
      expect(findCatalogCard(name), name).toBeDefined();
    }
    const overrides = CARD_OVERRIDES as typeof CARD_OVERRIDES & {
      readonly unitGear?: Readonly<Record<string, boolean>>;
    };
    for (const name of Object.keys(overrides.unitGear ?? {})) {
      expect(findCatalogCard(name), name).toBeDefined();
    }
  });

  it("stores Patched Porobot as a printed Unit-Gear: Gear type with printed Might and the unitGear flag", () => {
    const porobot = findCatalogCard("Patched Porobot")! as NonNullable<
      ReturnType<typeof findCatalogCard>
    > & { readonly unitGear?: boolean };
    const overrides = CARD_OVERRIDES as typeof CARD_OVERRIDES & {
      readonly unitGear?: Readonly<Record<string, boolean>>;
    };
    expect(porobot.type).toBe("gear");
    expect(porobot.unitGear).toBe(true);
    expect(porobot.might).toBe(2);
    expect(overrides.unitGear?.["Patched Porobot"]).toBe(true);
  });

  it("applies the rulesText override of The Zero Drive and its printed keywords", () => {
    const drive = findCatalogCard("The Zero Drive")!;
    expect(drive.rulesText).toEqual(CARD_OVERRIDES.rulesText!["The Zero Drive"]);
    expect(drive.printedKeywords).toEqual([{ name: "Equip" }, { name: "Deathknell" }]);
  });
});
