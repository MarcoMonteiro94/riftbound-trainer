// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CardList } from "@/components/table/Card";
import { MoveContext, type MoveInteraction } from "@/components/table/move-interaction";
import { PlayContext, type PlayInteraction } from "@/components/table/play-interaction";
import type { CardView } from "@/lib/sim/client";

// #892: an attached gear tag is a visible card of its own: a click (desktop),
// tap or long press (phone) opens the large preview without triggering Move.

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
  might: { printed: 2, effective: 3 },
  damage: 0,
  exhausted: false,
  stunned: false,
  buffs: 0,
  keywords: [],
  owner: "p1",
  controller: "p1",
  imageUrl: null,
  rulesText: [],
  label: "Clockwork Keeper, unit, cost 2, 3 Might, ready, with Doran's Shield attached",
  ...over,
});

const gear = card({
  id: "g1",
  name: "Doran's Shield",
  type: "gear",
  energyCost: 1,
  might: null,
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

const pointer = (target: Element, type: string, pointerType: string, init: object = {}) =>
  act(() => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    target.dispatchEvent(event);
  });

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

describe("attached gear tag preview (#892)", () => {
  it("a mouse click on the tag opens the gear large preview, not Move", () => {
    const moveCtx = move();
    const el = render(
      <MoveContext.Provider value={moveCtx}>
        <CardList cards={[unit]} size="board" />
      </MoveContext.Provider>,
    );
    const tag = el.querySelector<HTMLElement>("[data-attached-to='c1']")!;
    expect(tag).not.toBeNull();
    pointer(tag, "pointerdown", "mouse", { detail: 1 });
    pointer(tag, "pointerup", "mouse", { detail: 1 });
    act(() => void tag.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    expect(dialog()?.getAttribute("aria-label")).toBe("Doran's Shield, large preview");
    expect(dialog()!.textContent).toContain("+1 Might.");
    expect(moveCtx.toggle).not.toHaveBeenCalled();
    act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(dialog()).toBeNull();
    expect(moveCtx.toggle).not.toHaveBeenCalled();
  });

  it("a long press on the tag opens the dialog on the phone", () => {
    vi.useFakeTimers();
    try {
      const el = render(
        <MoveContext.Provider value={move()}>
          <CardList cards={[unit]} size="board" />
        </MoveContext.Provider>,
      );
      const tag = el.querySelector<HTMLElement>("[data-attached-to='c1']")!;
      pointer(tag, "pointerdown", "touch", { clientX: 10, clientY: 10 });
      act(() => void vi.advanceTimersByTime(600));
      expect(dialog()?.getAttribute("aria-label")).toBe("Doran's Shield, large preview");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a click on the expanded touch area outside the tag reaches the unit's Move", () => {
    const moveCtx = move();
    const el = render(
      <MoveContext.Provider value={moveCtx}>
        <CardList cards={[unit]} size="board" />
      </MoveContext.Provider>,
    );
    const hit = el.querySelector<HTMLElement>("[data-attached-hit]")!;
    const unitButton = el.querySelector<HTMLButtonElement>('button[aria-label^="Move "]')!;
    const original = document.elementFromPoint;
    document.elementFromPoint = () => unitButton;
    try {
      act(
        () =>
          void hit.dispatchEvent(
            new MouseEvent("click", { bubbles: true, detail: 1, clientX: 5, clientY: 5 }),
          ),
      );
    } finally {
      document.elementFromPoint = original;
    }
    expect(moveCtx.toggle).toHaveBeenCalledWith(unit.id);
    expect(dialog()).toBeNull();
  });

  it("keeps the gear's own Equip action when it can be attached again", () => {
    const playCtx = play({ canEquip: (id) => id === gear.id });
    const el = render(
      <PlayContext.Provider value={playCtx}>
        <CardList cards={[unit]} size="board" />
      </PlayContext.Provider>,
    );
    const tag = el.querySelector<HTMLElement>("[data-attached-to='c1']")!;
    act(() => void tag.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    expect(playCtx.select).toHaveBeenCalledWith(gear.id);
    expect(dialog()).toBeNull();
  });
});
