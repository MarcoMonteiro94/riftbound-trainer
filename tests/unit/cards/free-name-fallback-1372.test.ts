import { describe, expect, it } from "vitest";
import { getCardCatalog } from "@/lib/sim/cards";
import { FREE_NAME_FALLBACKS } from "@/lib/sim/engine";

describe("chooseName fallback names are real catalog entries (#1372)", () => {
  const catalog = getCardCatalog();

  it("the spell fallback is a catalog spell", () => {
    const card = catalog.find((entry) => entry.name === FREE_NAME_FALLBACKS.spell);
    expect(card, FREE_NAME_FALLBACKS.spell).toBeDefined();
    expect(card!.type).toBe("spell");
  });

  it("the tag fallback is a tag printed on a catalog card", () => {
    expect(
      catalog.some((entry) => entry.tags.includes(FREE_NAME_FALLBACKS.tag)),
      FREE_NAME_FALLBACKS.tag,
    ).toBe(true);
  });
});
