// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Card } from "@/components/table/Card";
import { Battlefield } from "@/components/table/Battlefield";
import { KEEP_CLEAR } from "@/components/table/help/OnboardingTip";
import { buildTableView, type CardView } from "@/lib/sim/client";
import { projectedPreview } from "@/lib/sim/client/fixtures/table-previews";

// #642: the 1440x900 board audit.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const view = () => {
  const { state, defs, viewer } = projectedPreview("board-1440");
  return buildTableView(state, defs, viewer);
};
const render = (card: CardView) => act(() => root.render(<Card card={card} />));

describe("an exhausted card", () => {
  it("carries an upright caption with its name and Might", () => {
    const annie = view().battlefields[0]!.yourUnits.find((c) => c.name === "Annie - Fiery")!;
    expect(annie.exhausted).toBe(true);
    render(annie);
    const caption = container.querySelector("[data-exhausted-caption]");
    expect(caption?.textContent).toContain("Annie - Fiery");
    expect(caption?.querySelector("[data-caption-might]")?.textContent).toBe(
      String(annie.might!.effective),
    );
  });

  it("shows the caption on an exhausted Recruit token too", () => {
    const recruit = view().opponent.base.find((c) => c.name === "Recruit" && c.exhausted)!;
    render(recruit);
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.querySelector("[data-exhausted-caption]")?.textContent).toBe("Recruit1");
  });

  it("is absent on a ready card", () => {
    const ready = view().opponent.base.find((c) => c.name === "Recruit" && !c.exhausted)!;
    render(ready);
    expect(container.querySelector("[data-exhausted-caption]")).toBeNull();
  });
});

describe("the battlefield art preview", () => {
  // jsdom has no PointerEvent: a MouseEvent of the same type with a pointerType.
  const pointer = (target: Element, type: string, pointerType: string) =>
    act(() => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 });
      Object.defineProperty(event, "pointerType", { value: pointerType });
      target.dispatchEvent(event);
    });
  const renderBattlefield = () => {
    const bf = view().battlefields[1]!;
    act(() => root.render(<Battlefield battlefield={bf} viewer="p1" />));
    return container.querySelector<HTMLButtonElement>("button[class*='bfPreview']")!;
  };
  const preview = () => document.querySelector<HTMLElement>('[data-testid="card-preview"]');

  // #981: a click/tap opens the same large dialog as the cards, with the
  // battlefield's name, type and rules text (hover stays a quick preview).
  it("opens the large dialog on a mouse click with its rules text, and closes on Escape returning focus", () => {
    const art = renderBattlefield();
    art.focus();
    pointer(art, "pointerdown", "mouse");
    pointer(art, "pointerup", "mouse");
    pointer(art, "click", "mouse");
    const p = preview()!;
    expect(p).not.toBeNull();
    expect(p.getAttribute("data-mode")).toBe("dialog");
    expect(p.getAttribute("data-landscape")).toBe("true");
    expect(p.closest('[role="dialog"]')).not.toBeNull();
    expect(p.querySelector('[data-testid="card-text"]')?.textContent?.length).toBeGreaterThan(0);
    expect(p.textContent).toContain("Battlefield");
    expect(p.textContent).toContain(view().battlefields[1]!.name);
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(preview()).toBeNull();
    expect(document.activeElement).toBe(art);
  });

  it("closes on a click outside the panel but stays open on a click inside it", () => {
    const art = renderBattlefield();
    pointer(art, "pointerdown", "mouse");
    pointer(art, "pointerup", "mouse");
    pointer(art, "click", "mouse");
    const p = preview()!;
    act(() => void p.click());
    expect(preview()).not.toBeNull();
    act(
      () =>
        void document.querySelector<HTMLElement>('[data-testid="card-preview-backdrop"]')!.click(),
    );
    expect(preview()).toBeNull();
  });

  it("still opens as a dialog from the keyboard", () => {
    const art = renderBattlefield();
    // A keyboard activation is a click with detail 0 and no pointer before it.
    act(() => art.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })));
    expect(preview()!.getAttribute("data-mode")).toBe("dialog");
    expect(preview()!.closest('[role="dialog"]')).not.toBeNull();
  });
});

describe("the help chip", () => {
  it("keeps clear of the bot's last action and the labels of the side panel's toggles", () => {
    container.innerHTML = `
      <div data-testid="bot-status"><p role="status">Bot's last action</p>
        <label><input type="checkbox" /><span>Skip animation</span></label></div>`;
    expect(container.querySelector('[data-testid="bot-status"]')!.matches(KEEP_CLEAR)).toBe(true);
    expect(container.querySelector("label")!.matches(KEEP_CLEAR)).toBe(true);
  });
});
