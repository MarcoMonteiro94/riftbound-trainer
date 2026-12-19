import { describe, expect, it } from "vitest";
import { getCardCatalog, setLabel, setName } from "@/lib/sim/cards";

describe("set names", () => {
  it("names every set that appears in the catalog", () => {
    const codes = new Set(getCardCatalog().flatMap((card) => card.prints.map((p) => p.set)));
    expect(codes.size).toBeGreaterThan(3);
    for (const code of codes) expect(setName(code), code).not.toBe(code);
  });

  it("spells out the full name, with the code in menus", () => {
    expect(setName("OGN")).toBe("Origins");
    expect(setLabel("OGN")).toBe("Origins (OGN)");
    expect(setName("RFTB")).toBe("Riftbound Bundles");
    expect(setLabel("RFTB")).toBe("Riftbound Bundles (RFTB)");
  });

  it("falls back to the code for an unknown set", () => {
    expect(setName("ZZZ")).toBe("ZZZ");
    expect(setLabel("ZZZ")).toBe("ZZZ");
  });
});
