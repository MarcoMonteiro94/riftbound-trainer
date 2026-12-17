// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LibraryCard } from "@/components/cards";
import { findCatalogCard, setName } from "@/lib/sim/cards";
import { unsupportedCatalogCard } from "../cards/fixtures/unsupported-card";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: { el: HTMLElement; root: ReturnType<typeof createRoot> }[] = [];
const render = (node: React.ReactNode) => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  mounted.push({ el, root });
  act(() => root.render(node));
  return el;
};

const preview = () => document.querySelector('[data-testid="card-preview"]');

const pointer = (target: Element, type: string, pointerType: string, init: object = {}) =>
  act(() => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    target.dispatchEvent(event);
  });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  for (const { el, root } of mounted.splice(0)) {
    act(() => root.unmount());
    el.remove();
  }
  document.body.innerHTML = "";
});

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe("LibraryCard", () => {
  it("is art-first with short metadata and no rules text in the grid", () => {
    const card = findCatalogCard("Incinerate")!;
    const el = render(<LibraryCard card={card} />);
    const tile = el.querySelector('[data-testid="card-tile"]')!;
    expect(tile.getAttribute("data-card-name")).toBe("Incinerate");
    expect(tile.getAttribute("data-card-type")).toBe("spell");
    expect(tile.getAttribute("data-card-domains")).toBe("fury");
    expect(tile.querySelector("h3")?.textContent).toBe("Incinerate");
    expect(tile.querySelector('[data-testid="card-cost"]')?.getAttribute("aria-label")).toBe(
      "Cost: 2 Energy",
    );
    expect(tile.querySelector('[data-testid="card-type"]')?.textContent).toBe("Spell");
    expect(tile.querySelector('[data-testid="card-sets"]')?.textContent).toContain(
      setName(card.prints[0]!.set),
    );
    expect(tile.textContent).toContain("Fury");
    expect(tile.querySelector('[data-testid="card-text"]')).toBeNull();
    expect(tile.textContent).not.toContain("Deal 2 to a unit at a battlefield.");
    const art = tile.querySelector<HTMLImageElement>('[data-testid="card-art"]');
    expect(art?.getAttribute("loading")).toBe("lazy");
    expect(art?.getAttribute("sizes")).toContain("vw");
    const button = tile.querySelector('button[aria-label="Preview Incinerate"]');
    expect(button).not.toBeNull();
    expect(tile.getAttribute("data-rules-support")).toBe("ready");
    expect(tile.querySelector('[data-testid="rules-support"]')?.textContent).toBe("Trainer-ready");
  });

  it("marks a card without a rules script", () => {
    const card = unsupportedCatalogCard();
    const el = render(<LibraryCard card={card} />);
    const tile = el.querySelector('[data-testid="card-tile"]')!;
    expect(tile.getAttribute("data-rules-support")).toBe("none");
    expect(tile.querySelector('[data-testid="rules-support"]')?.textContent).toBe(
      "No rules script",
    );
  });

  it("shows Might on units and keeps the long-name slot stable", () => {
    const card = findCatalogCard("Akali - Deadly Weapon")!;
    const el = render(<LibraryCard card={card} />);
    expect(el.querySelector('[data-testid="card-might"]')?.getAttribute("aria-label")).toBe(
      "Might 3",
    );
    expect(el.querySelector("h3")?.textContent).toBe("Akali - Deadly Weapon");
  });

  it("falls back to a readable placeholder when the art fails, keeping the name", () => {
    const card = findCatalogCard("Incinerate")!;
    const el = render(<LibraryCard card={card} />);
    const art = el.querySelector('[data-testid="card-art"]')!;
    act(() => {
      art.dispatchEvent(new Event("error"));
    });
    expect(el.querySelector('[data-testid="card-art"]')).toBeNull();
    expect(el.querySelector('[data-testid="card-art-frame"]')).toBeNull();
    expect(el.querySelector('[data-testid="card-art-fallback"]')).not.toBeNull();
    expect(el.querySelector("h3")?.textContent).toBe("Incinerate");
    expect(el.querySelector('[data-testid="card-type"]')?.textContent).toBe("Spell");
  });

  it("opens the full preview with rules text on hover, keeping the grid short", () => {
    const card = findCatalogCard("Incinerate")!;
    const el = render(<LibraryCard card={card} />);
    const trigger = el.querySelector('button[aria-label="Preview Incinerate"]')!;
    pointer(trigger, "pointerover", "mouse");
    advance(400);
    expect(preview()).not.toBeNull();
    expect(preview()!.textContent).toContain("Deal 2 to a unit at a battlefield.");
    expect(preview()!.querySelector('[data-testid="card-text"]')).not.toBeNull();
    expect(preview()!.querySelector('[data-testid="card-art"]')).not.toBeNull();
  });

  it("opens the preview dialog on click or keyboard activation, focuses it and closes with Escape", () => {
    const card = findCatalogCard("Incinerate")!;
    const el = render(<LibraryCard card={card} />);
    const trigger = el.querySelector<HTMLButtonElement>('button[aria-label="Preview Incinerate"]')!;
    act(() => trigger.focus());
    act(() => trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    expect(preview()).not.toBeNull();
    const dialog = preview()!.closest<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    const close = dialog.querySelector<HTMLButtonElement>('button[aria-label="Close preview"]')!;
    expect(close).not.toBeNull();
    expect(document.activeElement).toBe(close);
    expect(preview()!.textContent).toContain("Deal 2 to a unit at a battlefield.");
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(preview()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("traps Tab inside the preview actions and closes with the X button", () => {
    const card = findCatalogCard("Incinerate")!;
    const el = render(
      <LibraryCard card={card} previewActions={<button type="button">Add to deck…</button>} />,
    );
    const trigger = el.querySelector<HTMLButtonElement>('button[aria-label="Preview Incinerate"]')!;
    act(() => trigger.focus());
    act(() => trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    const dialog = preview()!.closest<HTMLElement>('[role="dialog"]')!;
    const close = dialog.querySelector<HTMLButtonElement>('button[aria-label="Close preview"]')!;
    const action = dialog.querySelector<HTMLButtonElement>("button:not([aria-label])")!;
    expect(action.textContent).toBe("Add to deck…");
    expect(document.activeElement).toBe(close);
    // Shift+Tab from the first wraps to the last action; Tab from the last wraps back.
    act(
      () =>
        void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true })),
    );
    expect(document.activeElement).toBe(action);
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" })));
    expect(document.activeElement).toBe(close);
    act(() => close.click());
    expect(preview()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("shows dialog-only preview actions and keeps the dialog open when an action is clicked", () => {
    const onAdd = vi.fn();
    const card = findCatalogCard("Incinerate")!;
    const el = render(
      <LibraryCard
        card={card}
        previewActions={
          <button type="button" onClick={onAdd}>
            Add to deck…
          </button>
        }
      />,
    );
    const trigger = el.querySelector('button[aria-label="Preview Incinerate"]')!;
    act(() => trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    const action = preview()!.querySelector("button")!;
    expect(action.textContent).toBe("Add to deck…");
    act(() => action.click());
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(preview()).not.toBeNull();
  });

  it("keeps the long-press dialog on touch and ignores the click that ends it", () => {
    const card = findCatalogCard("Incinerate")!;
    const el = render(<LibraryCard card={card} />);
    const trigger = el.querySelector('button[aria-label="Preview Incinerate"]')!;
    pointer(trigger, "pointerdown", "touch", { clientX: 10, clientY: 10 });
    advance(600);
    expect(preview()?.getAttribute("data-mode")).toBe("touch");
    pointer(trigger, "pointerup", "touch");
    act(() => trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    // The click that ends the long press does not switch the preview into click mode.
    expect(preview()?.getAttribute("data-mode")).toBe("touch");
  });
  it("links the name to the card's own page and shows how many variants share the tile", () => {
    const card = findCatalogCard("Bird")!;
    const el = render(<LibraryCard card={card} variants={["Bird // Bomb", "Bird // Buff"]} />);
    expect(el.querySelector('a[data-testid="card-link"]')?.getAttribute("href")).toBe(
      "/cards/bird",
    );
    expect(el.querySelector('[data-testid="card-variants"]')?.textContent).toBe("+2 variants");
    const plain = render(<LibraryCard card={findCatalogCard("Incinerate")!} />);
    expect(plain.querySelector('[data-testid="card-variants"]')).toBeNull();
  });

  it("offers the full-details link in the preview dialog", () => {
    const el = render(<LibraryCard card={findCatalogCard("Incinerate")!} />);
    const trigger = el.querySelector('button[aria-label="Preview Incinerate"]')!;
    act(() => trigger.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    expect(document.querySelector('[data-testid="open-details"]')?.getAttribute("href")).toBe(
      "/cards/incinerate",
    );
  });
});
