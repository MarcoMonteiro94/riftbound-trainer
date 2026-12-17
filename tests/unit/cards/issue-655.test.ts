import { describe, expect, it } from "vitest";
import {
  CardCatalogError,
  getCardCatalog,
  toCardDefinition,
  type CardOverrides,
  type CatalogCard,
} from "@/lib/sim/cards";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { forbidNetwork } from "./no-network";
import { formatUnmodelledWarning, unmodelledPathWarnings } from "../../../tools/unmodelled-paths";

forbidNetwork();

const NO_OVERRIDES: CardOverrides = { powerCost: {}, textSource: {} };

function card(name: string, overrides: Partial<CatalogCard> = {}): CatalogCard {
  return {
    name,
    type: "unit",
    supertype: null,
    domains: ["fury"],
    energyCost: 1,
    powerCount: 0,
    powerCostVerified: true,
    might: 1,
    imageUrl: null,
    tags: [],
    rulesText: [],
    printedKeywords: [],
    prints: [
      {
        riftbound_id: "tst-001-100",
        set: "TST",
        alternateArt: false,
        overnumbered: false,
        signature: false,
      },
    ],
    ...overrides,
  };
}

describe("toCardDefinition refuses a card that depends on an unmodelled path (#655)", () => {
  const multi = card("Test Multi Add", {
    domains: ["fury", "calm"],
    powerCount: 0,
    powerCostVerified: true,
  });

  it("refuses a multi-domain card whose script adds [C]", () => {
    const scripts = buildScriptMap([
      {
        name: "Test Multi Add",
        abilities: [
          {
            id: "addC",
            kind: "activated",
            cost: {},
            effect: { kind: "add", power: ["C"] },
          },
        ],
      },
    ]);
    expect(() => toCardDefinition(multi, NO_OVERRIDES, scripts)).toThrow(CardCatalogError);
    expect(() => toCardDefinition(multi, NO_OVERRIDES, scripts)).toThrow(
      /"Test Multi Add".*Add \[C\].*several domains.*not modelled/i,
    );
  });

  it("refuses a multi-domain spell whose effect adds [C]", () => {
    const scripts = buildScriptMap([
      {
        name: "Test Multi Add",
        abilities: [],
        effect: { kind: "add", power: ["C"] },
      },
    ]);
    expect(() => toCardDefinition(multi, NO_OVERRIDES, scripts)).toThrow(
      /Add \[C\].*several domains.*not modelled/i,
    );
  });

  it("keeps building the committed catalog with the real scripts", () => {
    for (const entry of getCardCatalog()) {
      expect(() => toCardDefinition(entry), entry.name).not.toThrow();
    }
  });
});

describe("cards:import warns when a new card may depend on an unmodelled path (#655)", () => {
  it("warns on a new multi-domain card that adds Power", () => {
    const next = card("New Multi Add", {
      domains: ["fury", "calm"],
      rulesText: ["[Reaction][>] :rb_exhaust:: [Add] :rb_rune_rainbow:."],
    });
    const warnings = unmodelledPathWarnings([next], new Set(), {});
    expect(warnings.map((warning) => warning.path)).toEqual(["add-c-multi-domain"]);
    expect(formatUnmodelledWarning(warnings[0]!)).toContain("New Multi Add");
  });

  it("warns on a new card that lets any player activate an ability (378.2)", () => {
    const next = card("New Market", {
      type: "battlefield",
      domains: [],
      rulesText: [
        ":rb_rune_rainbow::rb_rune_rainbow:: Draw 1. Each player may use this ability once on their turn (even if they don't control this battlefield).",
      ],
    });
    const warnings = unmodelledPathWarnings([next], new Set(), {});
    expect(warnings.map((warning) => warning.path)).toContain("any-player-378.2");
  });

  it("warns on a new card whose text looks like a Delayed Trigger with a cost", () => {
    const next = card("New Delayed", {
      type: "spell",
      domains: ["fury"],
      rulesText: [
        "The next time a friendly unit dies this turn, you may pay :rb_energy_1: to draw 1.",
      ],
    });
    const warnings = unmodelledPathWarnings([next], new Set(), {});
    expect(warnings.map((warning) => warning.path)).toContain("delayed-trigger-cost");
  });

  it("warns from the exact script check even when the text has no hint", () => {
    const scripts = buildScriptMap([
      {
        name: "New Scripted Multi",
        abilities: [
          {
            id: "addC",
            kind: "activated",
            cost: {},
            effect: { kind: "add", power: ["C"] },
          },
        ],
      },
    ]);
    const next = card("New Scripted Multi", { domains: ["fury", "calm"] });
    const warnings = unmodelledPathWarnings([next], new Set(), scripts);
    expect(warnings.map((warning) => warning.path)).toContain("add-c-multi-domain");
    expect(warnings[0]?.message).toMatch(/Add \[C\].*several domains/);
  });

  it("does not warn for cards already in the previous catalog or unrelated new cards", () => {
    const known = new Set(["New Market"]);
    const next = card("New Market", {
      type: "battlefield",
      domains: [],
      rulesText: ["Any player may use this ability once on their turn."],
    });
    expect(unmodelledPathWarnings([next], known, {})).toEqual([]);
    const vanilla = card("New Vanilla", { rulesText: [] });
    expect(unmodelledPathWarnings([vanilla], new Set(), {})).toEqual([]);
  });

  it("produces no warnings for the committed catalog when every name is known", () => {
    const catalog = getCardCatalog();
    const known = new Set(catalog.map((entry) => entry.name));
    expect(unmodelledPathWarnings(catalog, known, CARD_SCRIPTS)).toEqual([]);
  });

  it("has no warnings for existing cards such as Black Market when treated as known", () => {
    const catalog = getCardCatalog();
    const blackMarket = catalog.filter((entry) => entry.name === "Black Market");
    expect(blackMarket.length).toBeGreaterThan(0);
    expect(unmodelledPathWarnings(blackMarket, new Set(["Black Market"]), CARD_SCRIPTS)).toEqual(
      [],
    );
    // Without the known set the printed 378.2 text is flagged for review.
    expect(unmodelledPathWarnings(blackMarket, new Set(), CARD_SCRIPTS).length).toBeGreaterThan(0);
  });
});
