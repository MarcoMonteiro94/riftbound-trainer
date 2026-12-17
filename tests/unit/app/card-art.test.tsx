// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { Card } from "@/components/table/Card";
import type { CardView } from "@/lib/sim/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ART = "https://cmsassets.rgpub.io/sanity/images/test/a.png";

const view = (over: Partial<CardView> = {}): CardView => ({
  id: "c1",
  hidden: false,
  name: "Incinerate",
  type: "spell",
  domains: ["fury"],
  energyCost: 2,
  powerCost: [],
  might: null,
  damage: 0,
  exhausted: false,
  stunned: false,
  buffs: 0,
  keywords: [],
  owner: "p1",
  controller: "p1",
  imageUrl: ART,
  rulesText: [],
  label: "Incinerate",
  ...over,
});

const render = (card: CardView, size?: "board" | "hand") => {
  const el = document.createElement("div");
  act(() => createRoot(el).render(<Card card={card} size={size} />));
  return el;
};

describe("table Card art", () => {
  it("draws the art lazily and keeps the accessible name", () => {
    const el = render(view());
    const art = el.querySelector('[data-testid="card-art"]');
    expect(art?.getAttribute("loading")).toBe("lazy");
    expect(el.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("Incinerate");
  });

  it("sizes the art for its context", () => {
    expect(render(view(), "hand").querySelector("img")?.getAttribute("sizes")).toBe("256px");
    expect(render(view(), "board").querySelector("img")?.getAttribute("sizes")).toBe("256px");
  });

  it("shows no text name over the art, only as the no-art fallback", () => {
    const el = render(view());
    expect(el.textContent).not.toContain("Incinerate");
    act(() => {
      el.querySelector('[data-testid="card-art"]')!.dispatchEvent(new Event("error"));
    });
    expect(el.textContent).toContain("Incinerate");
  });

  it("falls back to the text card when the image fails", () => {
    const el = render(view());
    act(() => {
      el.querySelector('[data-testid="card-art"]')!.dispatchEvent(new Event("error"));
    });
    expect(el.querySelector("img")).toBeNull();
    expect(el.textContent).toContain("Incinerate");
  });

  it("has no art without a URL, for a hidden card and for a Facedown one", () => {
    expect(render(view({ imageUrl: null })).querySelector("img")).toBeNull();
    const hidden = render(
      view({ hidden: true, imageUrl: null, name: "Hidden card", label: "Hidden card" }),
    );
    expect(hidden.querySelector("img")).toBeNull();
    expect(hidden.querySelector('[data-hidden="true"]')).not.toBeNull();
    const facedown = render(view({ facedown: true, imageUrl: null }));
    expect(facedown.querySelector("img")).toBeNull();
  });
});
