// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Card, CardList } from "@/components/table/Card";
import { MoveContext, type MoveInteraction } from "@/components/table/move-interaction";
import { PlayContext, type PlayInteraction } from "@/components/table/play-interaction";
import type { CardView } from "@/lib/sim/client";

// #893: every visible card of the board is reachable from the keyboard. A card with no
// action of its own (Legend without an ability, exhausted unit, gear in Trash, attached
// gear tag) is a View button; Enter/Space opens the large preview, Close preview gets
// focus, Esc closes and returns focus to that control, and focus never lands on a bare
// image role.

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
afterEach(() => {
  for (const { el, root } of mounted.splice(0)) {
    act(() => root.unmount());
    el.remove();
  }
  document.body.innerHTML = "";
});

const card = (over: Partial<CardView> = {}): CardView => ({
  id: "c1",
  hidden: false,
  name: "Clockwork Keeper",
  type: "unit",
  domains: ["calm"],
  energyCost: 2,
  powerCost: [],
  might: { printed: 2, effective: 2 },
  damage: 0,
  exhausted: true,
  stunned: false,
  buffs: 0,
  keywords: [],
  owner: "p1",
  controller: "p1",
  imageUrl: null,
  rulesText: [],
  label: "Clockwork Keeper, unit, cost 2, 2 Might, exhausted",
  ...over,
});

const legend = card({
  id: "l1",
  name: "Azir - Emperor of the Sands",
  type: "legend",
  energyCost: 0,
  might: null,
  exhausted: false,
  rulesText: ["Deploy: play a Recruit."],
  label: "Azir - Emperor of the Sands, legend, cost 0, ready",
});

const gear = card({
  id: "g1",
  name: "Doran's Shield",
  type: "gear",
  energyCost: 1,
  might: null,
  exhausted: false,
  attachedTo: "c1",
  rulesText: ["+1 Might."],
  label: "Doran's Shield, gear, cost 1, ready, Equip, attached",
});

const unit = card({ equipped: [gear], attachments: ["Doran's Shield"] });

const move = (over: Partial<MoveInteraction> = {}): MoveInteraction => ({
  selected: [],
  canMove: (id) => id === unit.id,
  toggle: vi.fn(),
  canMoveTo: () => false,
  moveTo: () => {},
  ...over,
});

const play = (over: Partial<PlayInteraction> = {}): PlayInteraction => ({
  selected: null,
  reason: () => null,
  select: vi.fn(),
  explain: () => {},
  choose: () => {},
  cancel: () => {},
  canPlayAt: () => false,
  play: () => {},
  canEquip: () => false,
  ...over,
});

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const escape = () =>
  act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));

/** A keyboard activation of a native button (Enter/Space): click with detail 0. */
const keyActivate = (button: HTMLElement) =>
  act(() => void button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })));

describe("board card keyboard access (#893)", () => {
  it("a bare Legend is a View button; activation opens it, focuses Close and Esc returns focus", () => {
    const el = render(<Card card={legend} />);
    const view = el.querySelector<HTMLButtonElement>(
      'button[aria-label="View Azir - Emperor of the Sands, legend, cost 0, ready"]',
    )!;
    expect(view).not.toBeNull();
    const image = el.querySelector<HTMLElement>('[role="img"]')!;
    expect(image.getAttribute("tabindex")).toBeNull();

    act(() => view.focus());
    expect(document.activeElement).toBe(view);
    expect(document.activeElement?.getAttribute("role")).not.toBe("img");
    keyActivate(view);

    const open = dialog()!;
    expect(open).not.toBeNull();
    expect(open.getAttribute("aria-label")).toBe("Azir - Emperor of the Sands, large preview");
    const close = open.querySelector<HTMLButtonElement>('button[aria-label="Close preview"]')!;
    expect(document.activeElement).toBe(close);

    escape();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(view);
    expect(document.activeElement?.getAttribute("role")).not.toBe("img");
  });

  it("Space/click on the View control of an exhausted unit opens the dialog", () => {
    const el = render(<Card card={card()} />);
    const view = el.querySelector<HTMLButtonElement>(
      'button[aria-label="View Clockwork Keeper, unit, cost 2, 2 Might, exhausted"]',
    )!;
    act(() => view.focus());
    keyActivate(view);
    expect(dialog()?.getAttribute("aria-label")).toBe("Clockwork Keeper, large preview");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Close preview");
    escape();
    expect(document.activeElement).toBe(view);
  });

  it("a card with its own action (Move) keeps that single button and adds no wrapper", () => {
    const plain = card({ id: "c2", label: "Clockwork Keeper, unit, cost 2, 2 Might, exhausted" });
    const moveCtx = move({ canMove: (id) => id === plain.id });
    const el = render(
      <MoveContext.Provider value={moveCtx}>
        <CardList cards={[plain]} size="board" />
      </MoveContext.Provider>,
    );
    const buttons = [...el.querySelectorAll("button")];
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.getAttribute("aria-label")).toMatch(/^Move Clockwork Keeper/);
    expect(el.querySelector('button[aria-label^="View "]')).toBeNull();
  });

  it("an attached passive gear tag is focusable as View; activation opens it and Esc returns focus", () => {
    const moveCtx = move();
    const el = render(
      <MoveContext.Provider value={moveCtx}>
        <CardList cards={[unit]} size="board" />
      </MoveContext.Provider>,
    );
    const tag = el.querySelector<HTMLButtonElement>(
      'button[aria-label="View Doran\'s Shield, gear, cost 1, ready, Equip, attached"]',
    )!;
    expect(tag).not.toBeNull();
    expect(tag.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(
      "Doran's Shield, gear, cost 1, ready, Equip, attached",
    );
    act(() => tag.focus());
    expect(document.activeElement).toBe(tag);
    expect(document.activeElement?.getAttribute("role")).not.toBe("img");
    keyActivate(tag);
    expect(dialog()?.getAttribute("aria-label")).toBe("Doran's Shield, large preview");
    expect(dialog()!.textContent).toContain("+1 Might.");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Close preview");
    escape();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(tag);
    expect(moveCtx.toggle).not.toHaveBeenCalled();
  });

  it("an attached gear with its own Equip action does not get a nested View button", () => {
    const playCtx = play({ canEquip: (id) => id === gear.id });
    const el = render(
      <PlayContext.Provider value={playCtx}>
        <CardList cards={[unit]} size="board" />
      </PlayContext.Provider>,
    );
    expect(el.querySelector('button[aria-label^="View Doran"]')).toBeNull();
    const select = el.querySelector<HTMLButtonElement>(
      'button[aria-label="Select Doran\'s Shield, gear, cost 1, ready, Equip, attached, playable"]',
    )!;
    expect(select).not.toBeNull();
    expect(select.parentElement?.closest("button")).toBeNull();
  });

  it("a hidden or Facedown card is not offered as View", () => {
    const hidden = render(<Card card={card({ hidden: true, label: "Hidden card" })} />);
    expect(hidden.querySelector("button")).toBeNull();
    const facedown = render(
      <Card
        card={card({
          facedown: true,
          label: "Clockwork Keeper, unit, cost 2, 2 Might, ready, facedown",
        })}
      />,
    );
    expect(facedown.querySelector("button")).toBeNull();
  });
});
