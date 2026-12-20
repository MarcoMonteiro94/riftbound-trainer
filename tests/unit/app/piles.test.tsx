// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { PlayerArea } from "@/components/table/PlayerArea";
import type { CardView, PlayerView } from "@/lib/sim/client";

// #505: Main Deck, Trash and Banishment are piles with a count chip, not a text line.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const card = (id: string, name: string): CardView => ({
  id,
  hidden: false,
  name,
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
  imageUrl: null,
  rulesText: [],
  label: name,
});

const player = (over: Partial<PlayerView> = {}): PlayerView => ({
  seat: "p1",
  isViewer: true,
  title: "You",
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
  mainDeckCount: 30,
  mainDeck: null,
  runeDeckCount: 12,
  runeDeckCard: null,
  trash: [],
  banishmentCount: 0,
  banishment: [],
  ...over,
});

const mounted: { el: HTMLElement; root: ReturnType<typeof createRoot> }[] = [];
const render = (view: PlayerView) => {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  mounted.push({ el, root });
  act(() => root.render(<PlayerArea player={view} />));
  return el;
};

afterEach(() => {
  for (const { el, root } of mounted.splice(0)) {
    act(() => root.unmount());
    el.remove();
  }
});

const pile = (el: HTMLElement, kind: string) =>
  el.querySelector<HTMLElement>(`[data-pile="${kind}"]`);
const pageTrigger = (el: HTMLElement, kind: string) =>
  el.querySelector<HTMLButtonElement>(`[data-pile="${kind}"]`)!;
const chip = (el: HTMLElement, kind: string) =>
  pile(el, kind)?.querySelector('[data-testid="pile-count"]')?.textContent;

describe("piles", () => {
  it("shows Main Deck, Trash and Rune Deck counts as chips, and no text line", () => {
    const el = render(player());
    expect(chip(el, "main-deck")).toBe("30");
    expect(chip(el, "trash")).toBe("0");
    expect(chip(el, "rune-deck")).toBe("12");
    expect(pile(el, "main-deck")!.getAttribute("aria-label")).toBe("You: Main Deck, 30 cards");
    expect(pile(el, "trash")!.hasAttribute("data-empty")).toBe(true);
    expect(el.querySelector("dl")).toBeNull();
    expect(el.querySelector('[data-area="trash"]')).toBeNull();
  });

  it("shows Banishment only when it holds cards, with its top card", () => {
    expect(pile(render(player()), "banishment")).toBeNull();
    const el = render(
      player({
        banishmentCount: 2,
        banishment: [card("b1", "First Out"), card("b2", "Last Out")],
      }),
    );
    expect(chip(el, "banishment")).toBe("2");
    expect(pile(el, "banishment")!.getAttribute("aria-label")).toBe("You: Banishment, 2 cards");
    expect(pile(el, "banishment")!.textContent).toContain("Last Out");
  });

  it("opens the Trash and a revealed Main Deck as modal dialogs; the opponent's piles are flipped", () => {
    const el = render(
      player({
        seat: "p2",
        isViewer: false,
        title: "Opponent",
        trash: [card("t1", "Burnt")],
        mainDeck: [card("m1", "Top"), card("m2", "Next")],
        mainDeckCount: 2,
      }),
    );
    const trashTrigger = pile(el, "trash")!;
    expect(trashTrigger.tagName).toBe("BUTTON");
    expect(trashTrigger.getAttribute("aria-label")).toBe("Opponent: Trash, 1 card. Show the cards");
    expect(trashTrigger.getAttribute("aria-haspopup")).toBe("dialog");

    act(() => trashTrigger.click());
    const dialog = document.querySelector<HTMLElement>('[data-testid="pile-viewer"]')!;
    expect(dialog).not.toBeNull();
    expect(el.contains(dialog)).toBe(false);
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(document.getElementById(dialog.getAttribute("aria-labelledby")!)?.textContent).toBe(
      "Trash · 1 card",
    );
    expect(dialog.querySelector('button[aria-label="Close Trash"]')?.textContent).toBe("Close");
    expect(dialog.querySelectorAll('[role="img"]')).toHaveLength(1);
    expect(el.hasAttribute("inert")).toBe(true);
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Close Trash");

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector('[data-testid="pile-viewer"]')).toBeNull();
    expect(el.hasAttribute("inert")).toBe(false);
    expect(el.getAttribute("aria-hidden")).toBeNull();
    expect(document.activeElement).toBe(trashTrigger);

    const deckTrigger = pageTrigger(el, "main-deck");
    act(() => deckTrigger.click());
    const deckDialog = document.querySelector<HTMLElement>('[data-testid="pile-viewer"]')!;
    const list = deckDialog.querySelector('[aria-label="Opponent: Main Deck, top first"]')!;
    expect([...list.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Top", "Next"]);
    act(() => {
      deckDialog.querySelector<HTMLButtonElement>('button[aria-label="Close Main Deck"]')!.click();
    });
    expect(document.querySelector('[data-testid="pile-viewer"]')).toBeNull();
    expect(document.activeElement).toBe(deckTrigger);
    for (const kind of ["main-deck", "trash", "rune-deck"]) {
      expect(pile(el, kind)!.hasAttribute("data-flipped")).toBe(true);
    }
  });

  it("keeps focus inside the Trash dialog, closes on the backdrop, and restores the inert board", () => {
    const el = render(
      player({
        seat: "p1",
        isViewer: true,
        title: "You",
        trash: [card("t1", "Burnt"), card("t2", "Second")],
      }),
    );
    const trigger = pile(el, "trash")!;
    act(() => trigger.click());
    const dialog = document.querySelector<HTMLElement>('[data-testid="pile-viewer"]')!;
    const close = dialog.querySelector<HTMLButtonElement>('[aria-label="Close Trash"]')!;
    const viewButtons = [
      ...dialog.querySelectorAll<HTMLButtonElement>('button[aria-label^="View "]'),
    ];
    expect(viewButtons).toHaveLength(2);
    expect(document.activeElement).toBe(close);
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }),
      );
    });
    expect(dialog.contains(document.activeElement)).toBe(true);
    const backdrop = document.querySelector<HTMLElement>('[data-testid="pile-viewer-backdrop"]')!;
    act(() => {
      backdrop.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    });
    expect(document.querySelector('[data-testid="pile-viewer"]')).toBeNull();
    expect(el.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });
});
