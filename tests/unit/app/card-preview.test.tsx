// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayerArea } from "@/components/table/PlayerArea";
import { Card } from "@/components/table/Card";
import { CardTile } from "@/components/cards";
import { PlayTable } from "@/components/table/PlayTable";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController } from "@/lib/sim/client";
import { findCatalogCard } from "@/lib/sim/cards";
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
  rulesText: ["Deal 3 to a unit."],
  label: "Incinerate",
  ...over,
});

const mounted: { el: HTMLElement; root: ReturnType<typeof createRoot> }[] = [];
const render = (node: React.ReactNode) => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  mounted.push({ el, root });
  act(() => root.render(node));
  return el;
};

/** jsdom has no PointerEvent: a MouseEvent of the same type with a pointerType. */
const pointer = (target: Element, type: string, pointerType: string, init: object = {}) =>
  act(() => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    target.dispatchEvent(event);
  });

const preview = () => document.querySelector('[data-testid="card-preview"]');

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

describe("card preview: desktop hover", () => {
  it("shows the large art and the rules text after a short hover, hides on leave", () => {
    const el = render(<Card card={view()} />);
    const card = el.querySelector('[role="img"]')!;
    expect(preview()).toBeNull();
    pointer(card, "pointerover", "mouse");
    advance(400);
    const p = preview()!;
    expect(p).not.toBeNull();
    expect(p.textContent).toContain("Incinerate");
    expect(p.textContent).toContain("Deal 3 to a unit.");
    expect(p.querySelector('[data-testid="card-art"]')).not.toBeNull();
    pointer(card, "pointerout", "mouse", { relatedTarget: document.body });
    expect(preview()).toBeNull();
  });

  it("does not show if the pointer leaves before the delay", () => {
    const card = render(<Card card={view()} />).querySelector('[role="img"]')!;
    pointer(card, "pointerover", "mouse");
    advance(50);
    pointer(card, "pointerout", "mouse", { relatedTarget: document.body });
    advance(500);
    expect(preview()).toBeNull();
  });

  it("never intercepts the pointer, so selecting and playing still work", () => {
    const card = render(<Card card={view()} />).querySelector('[role="img"]')!;
    pointer(card, "pointerover", "mouse");
    advance(400);
    expect(preview()!.getAttribute("data-mode")).toBe("hover");
    expect(preview()!.getAttribute("aria-hidden")).toBe("true");
  });

  it("closes when the card is pressed (a click is a play, not a read)", () => {
    const card = render(<Card card={view()} />).querySelector('[role="img"]')!;
    pointer(card, "pointerover", "mouse");
    advance(400);
    pointer(card, "pointerdown", "mouse");
    expect(preview()).toBeNull();
  });

  it("rules text of a card without art still previews (text only)", () => {
    const card = render(<Card card={view({ imageUrl: null })} />).querySelector('[role="img"]')!;
    pointer(card, "pointerover", "mouse");
    advance(400);
    expect(preview()!.textContent).toContain("Deal 3 to a unit.");
    expect(preview()!.querySelector("img")).toBeNull();
  });
});

describe("card preview: a screen without hover (#638)", () => {
  const original = window.matchMedia;
  /** A phone: no input can hover (Chrome's touch emulation still sends mouse pointers). */
  const noHover = () =>
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  afterEach(() => {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: original });
  });

  it("a mouse pointer resting on a card after a tap never opens the hover preview", () => {
    noHover();
    const card = render(<Card card={view()} />).querySelector('[role="img"]')!;
    // The tap acts (a target, a play), then the card re-renders under the resting pointer.
    pointer(card, "pointerdown", "mouse");
    pointer(card, "pointerup", "mouse");
    pointer(card, "pointerover", "mouse");
    advance(7000);
    expect(preview()).toBeNull();
  });

  it("the long press still opens the large preview", () => {
    noHover();
    const card = render(<Card card={view()} />).querySelector('[role="img"]')!;
    pointer(card, "pointerdown", "touch", { clientX: 10, clientY: 10 });
    advance(700);
    expect(preview()?.getAttribute("data-mode")).toBe("touch");
  });
});

describe("card preview: touch long-press", () => {
  it("opens a dialog on a long press and closes on tap or Escape", () => {
    const card = render(<Card card={view()} />).querySelector('[role="img"]')!;
    pointer(card, "pointerdown", "touch", { clientX: 10, clientY: 10 });
    advance(300);
    expect(preview()).toBeNull();
    advance(300);
    const p = preview()!;
    expect(p.getAttribute("data-mode")).toBe("touch");
    expect(p.closest('[role="dialog"]')).not.toBeNull();
    // The lift of the finger right after the press does not close it.
    advance(10);
    act(() =>
      document.querySelector<HTMLElement>('[data-testid="card-preview-backdrop"]')!.click(),
    );
    expect(preview()).not.toBeNull();
    advance(500);
    act(() =>
      document.querySelector<HTMLElement>('[data-testid="card-preview-backdrop"]')!.click(),
    );
    expect(preview()).toBeNull();

    pointer(card, "pointerdown", "touch", { clientX: 10, clientY: 10 });
    advance(700);
    expect(preview()).not.toBeNull();
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(preview()).toBeNull();
  });

  it("a quick tap opens the floating peek, the next tap closes it, and a drag opens nothing", () => {
    const card = render(<Card card={view()} />).querySelector('[role="img"]')!;
    pointer(card, "pointerdown", "touch", { clientX: 10, clientY: 10 });
    advance(100);
    pointer(card, "pointerup", "touch");
    advance(700);
    expect(preview()?.getAttribute("data-mode")).toBe("peek");
    expect(preview()!.closest('[role="dialog"]')).toBeNull();
    act(() => void document.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
    expect(preview()).toBeNull();
    pointer(card, "pointerdown", "touch", { clientX: 10, clientY: 10 });
    pointer(card, "pointermove", "touch", { clientX: 10, clientY: 60 });
    advance(700);
    expect(preview()).toBeNull();
  });

  it("the click that ends a long press does not reach the card's action", () => {
    const onClick = vi.fn();
    const el = render(
      <button type="button" onClick={onClick}>
        <Card card={view()} />
      </button>,
    );
    const card = el.querySelector('[role="img"]')!;
    pointer(card, "pointerdown", "touch", { clientX: 10, clientY: 10 });
    advance(700);
    pointer(card, "pointerup", "touch");
    act(() => card.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    expect(onClick).not.toHaveBeenCalled();
    // A normal tap afterwards still plays.
    advance(1000);
    act(() =>
      document.querySelector<HTMLElement>('[data-testid="card-preview-backdrop"]')!.click(),
    );
    act(() => card.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("card preview: hidden cards", () => {
  it("never previews a hidden card or a Facedown one", () => {
    const hidden = render(
      <Card card={view({ hidden: true, imageUrl: null, rulesText: [], name: "Hidden card" })} />,
    ).querySelector('[role="img"]')!;
    pointer(hidden, "pointerover", "mouse");
    advance(600);
    pointer(hidden, "pointerdown", "touch", { clientX: 1, clientY: 1 });
    advance(900);
    expect(preview()).toBeNull();

    const facedown = render(<Card card={view({ facedown: true, imageUrl: null })} />).querySelector(
      '[role="img"]',
    )!;
    pointer(facedown, "pointerover", "mouse");
    advance(600);
    expect(preview()).toBeNull();
  });
});

describe("card preview: catalog", () => {
  it("previews from the tile art", () => {
    const catalogCard = findCatalogCard("Incinerate")!;
    const el = render(<CardTile card={catalogCard} />);
    const trigger = el.querySelector('[data-testid="card-art-frame"]')!;
    pointer(trigger, "pointerover", "mouse");
    advance(400);
    expect(preview()!.textContent).toContain(catalogCard.name);
    expect(preview()!.querySelector('[data-testid="card-art"]')).not.toBeNull();
  });
});

describe("card preview: portal events", () => {
  it("a tap on the backdrop is not swallowed as the long press click", () => {
    const el = render(<Card card={view()} />);
    const card = el.querySelector('[role="img"]')!;
    pointer(card, "pointerdown", "touch", { clientX: 10, clientY: 10 });
    advance(700);
    advance(500);
    act(() =>
      document.querySelector<HTMLElement>('[data-testid="card-preview-backdrop"]')!.click(),
    );
    expect(preview()).toBeNull();
  });
});

describe("card preview: Trash", () => {
  it("lets either player inspect every Trash card, including cards that cannot be played", () => {
    const el = render(
      <PlayerArea
        player={{
          seat: "p2",
          isViewer: false,
          title: "Opponent",
          points: 0,
          legend: null,
          champion: [],
          base: [],
          runes: [],
          pool: {
            energy: 0,
            universal: 0,
            power: { fury: 0, calm: 0, mind: 0, body: 0, chaos: 0, order: 0 },
          },
          hand: [],
          mainDeckCount: 0,
          mainDeck: null,
          runeDeckCount: 0,
          runeDeckCard: null,
          trash: [view(), view({ id: "c2", name: "Second card" })],
          banishmentCount: 0,
          banishment: [],
        }}
      />,
    );
    const trash = el.querySelector('details[data-area="trash"]');
    expect(trash).not.toBeNull();
    expect(trash!.querySelectorAll('[role="img"]')).toHaveLength(2);
    pointer(trash!.querySelector('[role="img"]')!, "pointerover", "mouse");
    advance(400);
    expect(preview()!.textContent).toContain("Deal 3 to a unit.");
  });
});

describe("card preview: unplayable hand card on touch (#275)", () => {
  it("long-pressing an unplayable card opens the preview with its reason and never plays it", () => {
    const controller = createScenarioController("main-three-runes");
    const before = controller.getState();
    const el = render(
      <MatchProvider controller={controller}>
        <PlayTable />
      </MatchProvider>,
    );
    const unplayable = [...el.querySelectorAll<HTMLButtonElement>("button")].find((button) =>
      button.getAttribute("aria-label")?.startsWith("Select a-unit-6"),
    )!;
    expect(unplayable.getAttribute("aria-disabled")).toBe("true");
    expect(unplayable.disabled).toBe(false);
    const card = unplayable.querySelector('[role="img"]')!;
    pointer(card, "pointerdown", "touch", { clientX: 10, clientY: 10 });
    advance(700);
    const dialog = preview()!.closest('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(preview()!.querySelector('[data-testid="preview-notice"]')?.textContent).toBe(
      "Can't play: Insufficient runes",
    );
    expect(controller.getState()).toBe(before);
  });
});

describe("card preview: modal focus (#275)", () => {
  it("focuses the close button, traps Tab, closes with X and returns focus to the card", () => {
    const el = render(<Card card={view()} />);
    const card = el.querySelector<HTMLButtonElement>('button[aria-label^="View "]')!;
    expect(card).not.toBeNull();
    expect(el.querySelector('[role="img"]')!.getAttribute("tabindex")).toBeNull();
    act(() => card.focus());
    pointer(card, "pointerdown", "touch", { clientX: 10, clientY: 10 });
    advance(700);
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    const close = dialog.querySelector<HTMLButtonElement>('button[aria-label="Close preview"]')!;
    expect(close).not.toBeNull();
    expect(document.activeElement).toBe(close);
    // Only the close button is focusable here: Tab and Shift+Tab stay inside.
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" })));
    expect(document.activeElement).toBe(close);
    act(
      () =>
        void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true })),
    );
    expect(document.activeElement).toBe(close);
    advance(400);
    act(() => close.click());
    expect(preview()).toBeNull();
    expect(document.activeElement).toBe(card);
  });
});
