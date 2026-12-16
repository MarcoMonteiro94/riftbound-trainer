// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { CardTile, DomainGlyph } from "@/components/cards";
import { DOMAINS } from "@/lib/sim/engine";
import { findCatalogCard, getCardCatalog, setName } from "@/lib/sim/cards";
import { unsupportedCatalogCard } from "../cards/fixtures/unsupported-card";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("CardTile", () => {
  it("shows name, type, domain, cost, keyword and text with symbols as icons", () => {
    const card = findCatalogCard("Incinerate")!;
    const el = document.createElement("div");
    act(() => createRoot(el).render(<CardTile card={card} actions={<button>Add</button>} />));
    expect(el.querySelector("h3")?.textContent).toBe("Incinerate");
    expect(el.querySelector('[data-testid="card-type"]')?.textContent).toBe("Spell");
    expect(el.querySelector('[data-testid="card-cost"]')?.getAttribute("aria-label")).toBe(
      "Cost: 2 Energy",
    );
    expect(el.textContent).toContain("Fury");
    expect(el.textContent).toContain("Deal 2 to a unit at a battlefield.");
    expect(el.textContent).not.toContain(":rb_");
    expect(el.querySelector("footer button")?.textContent).toBe("Add");
    expect(el.querySelector('[data-testid="rules-support"]')?.textContent).toBe("Trainer-ready");
  });

  it("shows the No rules script badge for an unsupported card", () => {
    const card = unsupportedCatalogCard();
    const el = document.createElement("div");
    act(() => createRoot(el).render(<CardTile card={card} variant="grid" />));
    expect(el.querySelector('[data-testid="rules-support"]')?.textContent).toBe("No rules script");
    expect(el.querySelector('[data-testid="card-tile"]')?.getAttribute("data-rules-support")).toBe(
      "none",
    );
  });

  it("renders symbols with a text alternative and shows Might", () => {
    const card = findCatalogCard("Akali - Deadly Weapon")!;
    const el = document.createElement("div");
    act(() => createRoot(el).render(<CardTile card={card} />));
    expect(el.querySelector('[aria-label="Might"]')).not.toBeNull();
    expect(el.textContent).not.toContain(":rb_");
    expect(el.querySelector('[data-testid="card-might"]')).not.toBeNull();
  });

  it("draws Rune symbols as icons with a name, one shape per domain", () => {
    const card = findCatalogCard("Akali - Deadly Weapon")!;
    const el = document.createElement("div");
    act(() => createRoot(el).render(<CardTile card={card} />));
    const rune = el.querySelector('[aria-label="Fury Rune"]');
    expect(rune?.querySelector("svg")).not.toBeNull();
    expect(el.querySelector('[aria-label="Might"] svg')).not.toBeNull();
    // The tile no longer leans on text glyphs.
    expect(el.textContent).not.toMatch(/[⚔◆↷▸]/);
  });

  it("gives every domain its own silhouette", () => {
    const shapes = new Set<string>();
    for (const domain of DOMAINS) {
      const el = document.createElement("div");
      act(() => createRoot(el).render(<DomainGlyph domain={domain} />));
      shapes.add(el.querySelector("path")!.getAttribute("d")!);
    }
    expect(shapes.size).toBe(DOMAINS.length);
  });

  it("shows the full set names only when asked", () => {
    const card = findCatalogCard("Incinerate")!;
    const plain = document.createElement("div");
    const withSets = document.createElement("div");
    act(() => createRoot(plain).render(<CardTile card={card} />));
    act(() => createRoot(withSets).render(<CardTile card={card} showSets />));
    expect(plain.querySelector('[data-testid="card-sets"]')).toBeNull();
    const text = withSets.querySelector('[data-testid="card-sets"]')?.textContent ?? "";
    for (const print of card.prints) {
      expect(text).toContain(setName(print.set));
      expect(setName(print.set)).not.toBe(print.set);
    }
  });

  it("shows the official art, lazy with explicit dimensions, and keeps the text beside it", () => {
    const card = findCatalogCard("Incinerate")!;
    const el = document.createElement("div");
    act(() => createRoot(el).render(<CardTile card={card} />));
    const art = el.querySelector<HTMLImageElement>('[data-testid="card-art"]');
    expect(art).not.toBeNull();
    expect(art?.getAttribute("loading")).toBe("lazy");
    expect(art?.getAttribute("width")).toBe("500");
    expect(art?.getAttribute("height")).toBe("700");
    expect(art?.getAttribute("alt")).toBe("");
    expect(art?.getAttribute("src")).toContain(encodeURIComponent(card.imageUrl!));
    expect(el.querySelector("h3")?.textContent).toBe("Incinerate");
  });

  it("marks above-the-fold art eager and high priority, with landscape sizes for Battlefields", () => {
    const card = findCatalogCard("Incinerate")!;
    const el = document.createElement("div");
    act(() => createRoot(el).render(<CardTile card={card} priority />));
    const art = el.querySelector<HTMLImageElement>('[data-testid="card-art"]');
    expect(art?.getAttribute("loading")).toBe("eager");
    expect(art?.getAttribute("fetchpriority")).toBe("high");
    expect(art?.getAttribute("width")).toBe("500");
    expect(art?.getAttribute("height")).toBe("700");

    const battlefield = getCardCatalog().find((c) => c.type === "battlefield")!;
    const wide = document.createElement("div");
    act(() => createRoot(wide).render(<CardTile card={battlefield} />));
    const wideArt = wide.querySelector<HTMLImageElement>('[data-testid="card-art"]');
    expect(wideArt?.getAttribute("width")).toBe("700");
    expect(wideArt?.getAttribute("height")).toBe("500");
  });

  it("falls back to the text tile when the image fails to load", () => {
    const card = findCatalogCard("Incinerate")!;
    const el = document.createElement("div");
    act(() => createRoot(el).render(<CardTile card={card} />));
    const art = el.querySelector('[data-testid="card-art"]')!;
    act(() => {
      art.dispatchEvent(new Event("error"));
    });
    expect(el.querySelector('[data-testid="card-art"]')).toBeNull();
    expect(el.querySelector('[data-testid="card-art-frame"]')).toBeNull();
    expect(el.querySelector("h3")?.textContent).toBe("Incinerate");
  });

  it("draws the text tile alone when the card has no image", () => {
    const card = { ...findCatalogCard("Incinerate")!, imageUrl: null };
    const el = document.createElement("div");
    act(() => createRoot(el).render(<CardTile card={card} />));
    expect(el.querySelector('[data-testid="card-art-frame"]')).toBeNull();
    expect(el.querySelector('[data-testid="card-cost"]')).not.toBeNull();
  });
});
