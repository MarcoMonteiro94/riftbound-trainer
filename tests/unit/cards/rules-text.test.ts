import { describe, expect, it } from "vitest";
import { parseRulesLine, rulesTextToPlain } from "@/lib/sim/cards/rules-text";
import { findCatalogCard, STARTER_DECKS } from "@/lib/sim/cards";

describe("parseRulesLine", () => {
  it("splits text, symbols and bracketed terms", () => {
    expect(parseRulesLine("[Action] Deal :rb_energy_2: to :rb_might: units.")).toEqual([
      { kind: "keyword", text: "Action" },
      { kind: "text", text: " Deal " },
      { kind: "symbol", symbol: { type: "energy", amount: 2 } },
      { kind: "text", text: " to " },
      { kind: "symbol", symbol: { type: "might" } },
      { kind: "text", text: " units." },
    ]);
  });

  it("knows exhaust and every rune symbol", () => {
    expect(parseRulesLine(":rb_exhaust::rb_rune_fury::rb_rune_rainbow:")).toEqual([
      { kind: "symbol", symbol: { type: "exhaust" } },
      { kind: "symbol", symbol: { type: "rune", domain: "fury" } },
      { kind: "symbol", symbol: { type: "rune", domain: "rainbow" } },
    ]);
  });

  it("turns [>] into the arrow symbol", () => {
    expect(parseRulesLine("[Empowered][>] go")[1]).toEqual({
      kind: "symbol",
      symbol: { type: "arrow" },
    });
  });

  it("keeps an unknown symbol as plain text", () => {
    expect(parseRulesLine(":rb_wat:")).toEqual([{ kind: "text", text: ":rb_wat:" }]);
  });
});

describe("rulesTextToPlain", () => {
  it("turns symbols and keywords into readable inline text for compact labels", () => {
    expect(rulesTextToPlain(["[Hidden] Play a 2 :rb_might: unit for :rb_energy_0:."])).toBe(
      "Hidden Play a 2 Might unit for 0 Energy.",
    );
    expect(rulesTextToPlain([":rb_exhaust::rb_rune_fury::rb_rune_rainbow: [>] go"])).toBe(
      "ExhaustFury Runeany domain Rune then go",
    );
  });
});

describe("starter deck rules text", () => {
  it("turns every :rb_ symbol of the starters into an icon, never raw text", () => {
    let symbols = 0;
    for (const deck of STARTER_DECKS) {
      const names = [
        deck.legend,
        deck.champion,
        ...deck.mainDeck.map((entry) => entry.name),
        ...deck.runes.map((entry) => entry.name),
        ...deck.battlefields,
      ];
      for (const name of names) {
        const card = findCatalogCard(name);
        expect(card, name).toBeDefined();
        for (const line of card!.rulesText) {
          for (const segment of parseRulesLine(line)) {
            if (segment.kind === "text")
              expect(segment.text, `${name}: ${line}`).not.toContain(":rb_");
            if (segment.kind === "symbol") symbols++;
          }
        }
      }
    }
    expect(symbols).toBeGreaterThan(0);
  });
});
