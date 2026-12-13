import { describe, expect, it } from "vitest";
import { parseRulesLine } from "@/lib/sim/cards/rules-text";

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
