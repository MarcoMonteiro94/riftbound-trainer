// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CardList } from "@/components/table/Card";
import { MoveContext, type MoveInteraction } from "@/components/table/move-interaction";
import { PlayContext, type PlayInteraction } from "@/components/table/play-interaction";
import type { CardView } from "@/lib/sim/client";

// #1166: a unit gear is a unit on the board: its Standard Move is reachable by mouse and
// keyboard, loose or Attached, and does not hide behind Equip or the Attached gear View.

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
  name: "Steel Paws",
  type: "unit",
  domains: ["calm"],
  energyCost: 1,
  powerCost: [],
  might: { printed: 0, effective: 1 },
  damage: 0,
  exhausted: false,
  stunned: false,
  buffs: 0,
  keywords: [],
  owner: "p1",
  controller: "p1",
  imageUrl: null,
  rulesText: [],
  label: "Steel Paws, unit, cost 1, 1 Might, ready",
  ...over,
});

const looseHexplate = card({
  id: "g1",
  name: "Experimental Hexplate",
  type: "gear",
  energyCost: 1,
  might: { printed: 0, effective: 1 },
  label: "Experimental Hexplate, gear, cost 1, 1 Might, ready, Equip",
});

const attachedHexplate = card({
  id: "g2",
  name: "Experimental Hexplate",
  type: "gear",
  energyCost: 1,
  might: { printed: 0, effective: 1 },
  attachedTo: "c1",
  label: "Experimental Hexplate, gear, cost 1, 1 Might, ready, Equip, attached",
});

const hostWithHexplate = card({
  equipped: [attachedHexplate],
  attachments: ["Experimental Hexplate"],
  label: "Steel Paws, unit, cost 1, 1 Might, ready, with Experimental Hexplate attached",
});

const move = (over: Partial<MoveInteraction> = {}): MoveInteraction => ({
  selected: [],
  canMove: () => false,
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

const button = (el: HTMLElement, prefix: string) =>
  [...el.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
    (b.getAttribute("aria-label") ?? "").startsWith(prefix),
  );

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

describe("#1166 board controls: unit gear Move", () => {
  it("prefers Move over Equip for a loose unit gear and toggles Move on click", () => {
    const moveCtx = move({ canMove: (id) => id === looseHexplate.id });
    const playCtx = play({ canEquip: (id) => id === looseHexplate.id });
    const el = render(
      <PlayContext.Provider value={playCtx}>
        <MoveContext.Provider value={moveCtx}>
          <CardList cards={[looseHexplate]} size="board" />
        </MoveContext.Provider>
      </PlayContext.Provider>,
    );
    const moveButton = button(el, "Move Experimental Hexplate");
    expect(moveButton).toBeDefined();
    expect(button(el, "Select Experimental Hexplate")).toBeUndefined();
    expect(moveButton!.textContent).toContain("1");
    act(() => void moveButton!.click());
    expect(moveCtx.toggle).toHaveBeenCalledWith(looseHexplate.id);
    expect(playCtx.select).not.toHaveBeenCalled();
  });

  it("keeps the Attached unit gear's Move clickable over the tag, with no nested View", () => {
    const moveCtx = move({ canMove: (id) => id === attachedHexplate.id });
    const playCtx = play({ canEquip: (id) => id === attachedHexplate.id });
    const el = render(
      <PlayContext.Provider value={playCtx}>
        <MoveContext.Provider value={moveCtx}>
          <CardList cards={[hostWithHexplate]} size="board" />
        </MoveContext.Provider>
      </PlayContext.Provider>,
    );
    const moveButton = button(el, "Move Experimental Hexplate");
    expect(moveButton).toBeDefined();
    expect(moveButton!.querySelector("[data-attached-to]")).not.toBeNull();
    expect(button(el, "View Experimental Hexplate")).toBeUndefined();
    expect(button(el, "Select Experimental Hexplate")).toBeUndefined();
    const tag = moveButton!.querySelector<HTMLElement>("[data-attached-to]")!;
    act(() => void tag.click());
    expect(moveCtx.toggle).toHaveBeenCalledWith(attachedHexplate.id);
    expect(dialog()).toBeNull();
  });

  it("still lets an Attached gear without Move keep its View/Equip behavior", () => {
    const playCtx = play({ canEquip: (id) => id === attachedHexplate.id });
    const el = render(
      <PlayContext.Provider value={playCtx}>
        <MoveContext.Provider value={move()}>
          <CardList cards={[hostWithHexplate]} size="board" />
        </MoveContext.Provider>
      </PlayContext.Provider>,
    );
    expect(button(el, "Move Experimental Hexplate")).toBeUndefined();
    const select = button(el, "Select Experimental Hexplate");
    expect(select).toBeDefined();
    const tag = select!.querySelector<HTMLElement>("[data-attached-to]")!;
    act(() => void tag.click());
    expect(playCtx.select).toHaveBeenCalledWith(attachedHexplate.id);
  });
});
