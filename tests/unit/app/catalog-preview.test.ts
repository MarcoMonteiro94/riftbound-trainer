import { describe, expect, it } from "vitest";
import { catalogPreview } from "@/components/cards/catalog-preview";
import { findCatalogCard } from "@/lib/sim/cards";

// #725: the large preview of a card known only by name (chain, decisions, setup, log).
describe("catalogPreview", () => {
  it("gives the printed art and rules text of a card", () => {
    const printed = findCatalogCard("Incinerate")!;
    const preview = catalogPreview("Incinerate")!;
    expect(preview.name).toBe("Incinerate");
    expect(preview.imageUrl).toBe(printed.imageUrl);
    expect(preview.rulesText).toEqual(printed.rulesText);
    expect(preview.landscape).toBe(false);
  });

  it("prints a Battlefield landscape and names a Champion unit", () => {
    expect(catalogPreview("Void Gate")).toMatchObject({ typeLine: "Battlefield", landscape: true });
    expect(catalogPreview("Annie - Fiery")?.typeLine).toBe("Champion Unit");
  });

  it("is null for a name the catalog does not know", () => {
    expect(catalogPreview("No Such Card")).toBeNull();
  });
});
