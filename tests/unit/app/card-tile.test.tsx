// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { CardTile } from "@/components/cards";
import { findCatalogCard } from "@/lib/sim/cards";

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
  });

  it("renders symbols with a text alternative and shows Might", () => {
    const card = findCatalogCard("Akali - Deadly Weapon")!;
    const el = document.createElement("div");
    act(() => createRoot(el).render(<CardTile card={card} />));
    expect(el.querySelector('[aria-label="Might"]')).not.toBeNull();
    expect(el.textContent).not.toContain(":rb_");
    expect(el.querySelector('[data-testid="card-might"]')).not.toBeNull();
  });
});
