// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { Card } from "@/components/table/Card";
import type { CardView } from "@/lib/sim/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ART = "https://cmsassets.rgpub.io/sanity/images/test/a.png";

// Extended so the red-first job (tests against main's src) still typechecks these tests.
type TestCardView = Partial<CardView> & { tokenBackdropUrl?: string | null };

const view = (over: TestCardView = {}): CardView => ({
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

// #754: a token with no print draws a placeholder with its name, type and Might.
describe("table Card token placeholder (#754)", () => {
  const sand = (over: TestCardView = {}) =>
    view({
      name: "Sand Soldier",
      type: "unit",
      domains: [],
      energyCost: 0,
      might: { printed: 2, effective: 2 },
      imageUrl: null,
      token: true,
      tags: ["Shurima"],
      label: "Sand Soldier, unit, 2 Might, ready",
      ...over,
    });

  it("shows name, 'Unit token', tags and Might with the creator art cropped behind", () => {
    const el = render(sand({ tokenBackdropUrl: ART }));
    const placeholder = el.querySelector('[data-testid="token-placeholder"]')!;
    expect(placeholder.textContent).toContain("Sand Soldier");
    expect(placeholder.textContent).toContain("Unit token");
    expect(placeholder.textContent).toContain("Shurima");
    expect(el.textContent).toContain("2");
    const backdrop = placeholder.querySelector<HTMLImageElement>(
      'img[data-testid="token-backdrop-art"]',
    );
    expect(backdrop, "creator card art backdrop").not.toBeNull();
    expect(backdrop!.getAttribute("alt")).toBe("");
    expect(backdrop!.getAttribute("src")).toContain("a.png");
  });

  it("still draws the text frame when no creator art is available", () => {
    const el = render(sand({ tokenBackdropUrl: null }));
    const placeholder = el.querySelector('[data-testid="token-placeholder"]')!;
    expect(placeholder.textContent).toContain("Sand Soldier");
    expect(placeholder.textContent).toContain("Unit token");
    expect(el.querySelector("img")).toBeNull();
  });

  it("hides the creator art but keeps the text frame when the backdrop fails to load", () => {
    const el = render(sand({ tokenBackdropUrl: ART }));
    act(() => {
      el.querySelector('[data-testid="token-backdrop-art"]')!.dispatchEvent(new Event("error"));
    });
    expect(el.querySelector('[data-testid="token-backdrop-art"]')).toBeNull();
    const placeholder = el.querySelector('[data-testid="token-placeholder"]')!;
    expect(placeholder.textContent).toContain("Sand Soldier");
    expect(placeholder.textContent).toContain("Unit token");
  });

  it("names a gear token as Gear token", () => {
    const el = render(sand({ name: "Scrap", type: "gear", might: null, tags: ["Scrap"] }));
    expect(el.querySelector('[data-testid="token-placeholder"]')!.textContent).toContain(
      "Gear token",
    );
  });

  it("draws no placeholder when the token has art, and none for a deck card without art", () => {
    expect(
      render(sand({ imageUrl: ART })).querySelector('[data-testid="token-placeholder"]'),
    ).toBeNull();
    expect(
      render(sand({ token: false })).querySelector('[data-testid="token-placeholder"]'),
    ).toBeNull();
  });

  it("falls back to the placeholder when the token's art fails to load", () => {
    const el = render(sand({ imageUrl: ART }));
    act(() => {
      el.querySelector('[data-testid="card-art"]')!.dispatchEvent(new Event("error"));
    });
    expect(el.querySelector('[data-testid="token-placeholder"]')).not.toBeNull();
  });
});
