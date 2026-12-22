// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AbilityCard,
  AbilityContext,
  type AbilityInteraction,
} from "@/components/table/ability-interaction";
import { CardList } from "@/components/table/Card";
import { tagAt } from "@/components/table/equipment-touch";
import { MoveContext, type MoveInteraction } from "@/components/table/move-interaction";
import { PickContext, type PickInteraction } from "@/components/table/pick-interaction";
import type { CardView } from "@/lib/sim/client";

// #1291: on touch, a tap anywhere on a unit with an action is that action; a long
// press on a tag opens the Equipment. With a mouse the tag opens it and the centre
// strip keeps the unit reachable. #1297: the battlefield AbilityHost button must
// not inherit pointer-events: none.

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
  document.body.innerHTML = "";
});

const card = (over: Partial<CardView> = {}): CardView => ({
  id: "c1",
  hidden: false,
  name: "Azir - Ascendant",
  type: "unit",
  domains: ["calm"],
  energyCost: 6,
  powerCost: [],
  might: { printed: 6, effective: 6 },
  damage: 0,
  exhausted: true,
  stunned: false,
  buffs: 0,
  keywords: [],
  owner: "p1",
  controller: "p1",
  imageUrl: null,
  rulesText: [],
  label: "Azir - Ascendant, unit, cost 6, 6 Might, exhausted",
  ...over,
});

const ability: AbilityInteraction = {
  optionsOf: () => [
    { key: "a", label: "Activate: Action · Azir - Ascendant", short: "Activate", parts: [] },
  ],
  activate: vi.fn(),
  selected: null,
  toggle: vi.fn(),
};

const stripCss = (file: string) =>
  readFileSync(path.resolve(__dirname, "../../..", file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");

describe("Equipment hit target (#1291)", () => {
  it("renders the equipped marker on the ability host so its centre strip can stack above tags", () => {
    act(() =>
      root.render(
        <AbilityContext.Provider value={ability}>
          <AbilityCard card={card({ equipped: [card({ id: "g1", type: "gear" })] })}>
            <span>card</span>
          </AbilityCard>
        </AbilityContext.Provider>,
      ),
    );
    const host = container.querySelector<HTMLElement>('[data-testid="ability-card"]')!;
    expect(host.getAttribute("data-equipped")).toBe("true");
    expect(host.querySelector("button")?.getAttribute("aria-label")).toMatch(/^Abilities of /);
  });

  it("keeps the centre strip on action controls above the attached band but not on the inert View button", () => {
    const css = stripCss("src/components/table/table.module.css");
    expect(css).toMatch(
      /\.cardSlot\[data-equipped\] > button:not\(\.cardViewButton\)::after, \.cardSlot\[data-equipped\] > div > button::after \{ content: ""; position: absolute; top: 50%; left: 50%; z-index: 4; width: 12px; height: 6px; transform: translate\(-50%, -50%\); border-radius: var\(--radius-sm\); background: transparent; pointer-events: auto; \}/,
    );
    const play = stripCss("src/components/table/play.module.css");
    expect(play).toMatch(
      /li\[data-equipped\] > \.cardButton:not\(:disabled\):not\(\[aria-disabled="true"\]\), li\[data-equipped\] > \* > \.cardButton:not\(:disabled\):not\(\[aria-disabled="true"\]\) \{ transform: none; top: -2px; \}/,
    );
    const abilityCss = stripCss("src/components/table/ability.module.css");
    expect(abilityCss).toMatch(/\.abilityHost\[data-equipped="true"\] \{ z-index: auto; \}/);
  });
});

const gear = card({
  id: "g1",
  name: "Doran's Shield",
  type: "gear",
  might: null,
  exhausted: false,
  attachedTo: "c1",
  label: "Doran's Shield, gear, attached",
});
const equippedUnit = card({
  exhausted: false,
  equipped: [gear],
  attachments: [gear.name],
  label: "Azir - Ascendant, unit, ready",
});

const coarsePointer = (coarse: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: coarse && query === "(pointer: coarse)",
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

function board({ move = true, pickGear = false } = {}) {
  const toggle = vi.fn();
  const tap = vi.fn();
  const moveCtx: MoveInteraction = {
    selected: [],
    canMove: (id) => move && id === equippedUnit.id,
    toggle,
    canMoveTo: () => false,
    moveTo: () => {},
  };
  const pickCtx: PickInteraction | null = pickGear
    ? {
        decisionId: "d1",
        eligible: new Set([gear.id]),
        selected: [],
        max: 1,
        onTable: true,
        targeting: false,
        confirmsOnTap: false,
        canConfirm: false,
        toggle: () => {},
        tap,
        confirm: () => false,
        clear: () => {},
      }
    : null;
  act(() =>
    root.render(
      <PickContext.Provider value={pickCtx}>
        <MoveContext.Provider value={moveCtx}>
          <CardList cards={[equippedUnit]} size="board" />
        </MoveContext.Provider>
      </PickContext.Provider>,
    ),
  );
  const tag = container.querySelector<HTMLElement>("[data-attached-to]")!;
  tag.getBoundingClientRect = () => new DOMRect(0, 40, 50, 13);
  const unit = container.querySelector<HTMLElement>('button[aria-label^="Move "]');
  return { toggle, tap, tag, unit };
}

/** A touch press on `target` at a point, as the browser sends it. */
function pointer(type: string, target: HTMLElement, y: number) {
  const event = new MouseEvent(type, { bubbles: true, clientX: 10, clientY: y });
  Object.defineProperty(event, "pointerType", { value: "touch" });
  act(() => void target.dispatchEvent(event));
}
const click = (target: HTMLElement) =>
  act(() => void target.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
const preview = () => document.querySelector('[role="dialog"][aria-label$="large preview"]');

describe("touch on an equipped unit (#1291)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    coarsePointer(true);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("finds the tag under a point", () => {
    const boxes = [new DOMRect(0, 0, 50, 13), new DOMRect(0, 14, 50, 13)];
    expect(tagAt(boxes, { x: 25, y: 20 })).toBe(1);
    expect(tagAt(boxes, { x: 25, y: 40 })).toBe(-1);
  });

  it("gives a short tap on a tag to the unit and keeps a View button for the keyboard", () => {
    const { toggle, unit } = board();
    const view = container.querySelector<HTMLElement>(`button[aria-label="View ${gear.label}"]`)!;
    expect(view.textContent).toBe("");
    expect(container.querySelector("[data-attached-hit]")).toBeNull();
    pointer("pointerdown", unit!, 45);
    pointer("pointerup", unit!, 45);
    click(unit!);
    expect(toggle).toHaveBeenCalledWith(equippedUnit.id);
    expect(preview()).toBeNull();
    act(() => view.click());
    expect(preview()?.getAttribute("aria-label")).toBe("Doran's Shield, large preview");
  });

  it("opens the Equipment on a long press on its tag without acting on the unit", () => {
    const { toggle, unit } = board();
    pointer("pointerdown", unit!, 45);
    act(() => void vi.advanceTimersByTime(600));
    expect(preview()?.getAttribute("aria-label")).toBe("Doran's Shield, large preview");
    pointer("pointerup", unit!, 45);
    click(unit!);
    expect(toggle).not.toHaveBeenCalled();
  });

  it("leaves a long press outside the tags to the unit card", () => {
    const { unit } = board();
    pointer("pointerdown", unit!.querySelector<HTMLElement>("[data-card-id]")!, 5);
    act(() => void vi.advanceTimersByTime(600));
    expect(preview()?.getAttribute("aria-label")).toBe("Azir - Ascendant, large preview");
  });

  it("keeps the tag's own short tap when the Equipment is the one to choose", () => {
    const { toggle, tap } = board({ pickGear: true });
    const choose = container.querySelector<HTMLElement>('button[aria-label^="Choose "]')!;
    click(choose.querySelector<HTMLElement>("[data-attached-to]")!);
    expect(tap).toHaveBeenCalledWith(gear.id);
    expect(toggle).not.toHaveBeenCalled();
  });

  it("keeps the tag as its own View target when the unit has no action", () => {
    board({ move: false });
    const view = container.querySelector<HTMLElement>(`button[aria-label="View ${gear.label}"]`)!;
    expect(view.querySelector("[data-attached-to]")).not.toBeNull();
    expect(view.querySelector("[data-attached-hit]")).not.toBeNull();
  });

  it("keeps the tag as its own View target with a mouse", () => {
    coarsePointer(false);
    board();
    const view = container.querySelector<HTMLElement>(`button[aria-label="View ${gear.label}"]`)!;
    expect(view.querySelector("[data-attached-to]")).not.toBeNull();
  });
});

describe("battlefield ability button (#1297)", () => {
  it("lets the AbilityHost button take pointer events inside the battlefield card slot", () => {
    const css = stripCss("src/components/table/table.module.css");
    expect(css).toMatch(
      /\.bfUnits \.cardSlot \{ pointer-events: none; \} \.bfUnits \.cardSlot > button, \.bfUnits \.cardSlot > a, \.bfUnits \.cardSlot > \.card \{ pointer-events: auto; \} \.bfUnits \.cardSlot > div > button \{ pointer-events: auto; \}/,
    );
  });
});
