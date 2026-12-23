// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CardList, EQUIPMENT_LIST_MIN } from "@/components/table/Card";
import { MoveContext, type MoveInteraction } from "@/components/table/move-interaction";
import { PickContext, type PickInteraction } from "@/components/table/pick-interaction";
import type { CardView } from "@/lib/sim/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const gear = (index: number): CardView => ({
  id: `g${index}`,
  hidden: false,
  name: `Gear ${index}`,
  type: "gear",
  domains: ["calm"],
  energyCost: 1,
  powerCost: [],
  might: null,
  damage: 0,
  exhausted: false,
  stunned: false,
  buffs: 0,
  keywords: [],
  owner: "p1",
  controller: "p1",
  attachedTo: "u1",
  imageUrl: null,
  rulesText: [],
  label: `Gear ${index}, gear, cost 1, ready, attached`,
});

const unit = (count: number, exhausted = false): CardView => {
  const gears = Array.from({ length: count }, (_, i) => gear(i + 1));
  return {
    id: "u1",
    hidden: false,
    name: "Apprentice Smith",
    type: "unit",
    domains: ["calm"],
    energyCost: 2,
    powerCost: [],
    might: { printed: 2, effective: 2 + count },
    damage: 0,
    exhausted,
    stunned: false,
    buffs: 0,
    keywords: [],
    owner: "p1",
    controller: "p1",
    equipped: gears,
    attachments: gears.map((g) => g.name),
    imageUrl: null,
    rulesText: [],
    label: `Apprentice Smith, unit, cost 2, ${2 + count} Might, ${exhausted ? "exhausted" : "ready"}`,
  };
};

function board(count: number, options: { pick?: string[]; exhausted?: boolean } = {}) {
  const toggle = vi.fn();
  const tap = vi.fn();
  const moveCtx: MoveInteraction = {
    selected: [],
    canMove: (id) => id === "u1",
    toggle,
    canMoveTo: () => false,
    moveTo: () => {},
  };
  const pickCtx: PickInteraction | null = options.pick
    ? {
        decisionId: "d1",
        eligible: new Set(options.pick),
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
  const cards = [unit(count, options.exhausted)];
  act(() =>
    root.render(
      <PickContext.Provider value={pickCtx}>
        <MoveContext.Provider value={moveCtx}>
          <CardList cards={cards} size="board" />
        </MoveContext.Provider>
      </PickContext.Provider>,
    ),
  );
  return { toggle, tap };
}

const byLabel = (rootNode: ParentNode, name: string) =>
  [...rootNode.querySelectorAll<HTMLElement>("button,[role='button']")].filter(
    (button) => button.getAttribute("aria-label") === name,
  );

describe("Equipment list with 4+ Equipment (#1342)", () => {
  it("keeps individual tags below the threshold", () => {
    expect(EQUIPMENT_LIST_MIN).toBe(4);
    for (const count of [1, 2, 3]) {
      board(count);
      expect(container.querySelector('button[aria-label$="Equipment"]')).toBeNull();
      for (let i = 1; i <= count; i++) {
        expect(byLabel(container, `View ${gear(i).label}`)).toHaveLength(1);
      }
      act(() => root.unmount());
      root = createRoot(container);
    }
  });

  it("shows one summary label that opens a list with each Equipment preview", () => {
    board(5);
    expect(container.querySelectorAll("[data-attached-to]")).toHaveLength(0);
    const summary = container.querySelector<HTMLButtonElement>('button[aria-label="5 Equipment"]')!;
    expect(summary).not.toBeNull();
    expect(summary.getAttribute("aria-expanded")).toBe("false");
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    act(() => summary.click());
    expect(summary.getAttribute("aria-expanded")).toBe("true");
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][data-attached-list]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("aria-label")).toBe("Apprentice Smith Equipment");
    for (let i = 1; i <= 5; i++) {
      const row = dialog.querySelector<HTMLButtonElement>(
        `button[aria-label="View ${gear(i).label}"]`,
      );
      expect(row, `row ${i}`).not.toBeNull();
      act(() => row!.click());
      const preview = document.querySelector<HTMLElement>(
        '[role="dialog"][aria-label$="large preview"]',
      );
      expect(preview?.getAttribute("aria-label")).toBe(`Gear ${i}, large preview`);
      act(() => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
    }
    expect(dialog.querySelectorAll("li")).toHaveLength(5);
  });

  it("opens each Equipment preview from the keyboard", () => {
    board(6);
    act(() =>
      container.querySelector<HTMLButtonElement>('button[aria-label="6 Equipment"]')!.click(),
    );
    const row = document.body.querySelector<HTMLButtonElement>(
      `button[aria-label="View ${gear(2).label}"]`,
    )!;
    act(() => row.focus());
    expect(document.activeElement).toBe(row);
    act(() => {
      row.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    });
    const preview = document.querySelector<HTMLElement>(
      '[role="dialog"][aria-label$="large preview"]',
    );
    expect(preview?.getAttribute("aria-label")).toBe("Gear 2, large preview");
  });

  it("marks the summary as a target in a decision and only opens on tap", () => {
    const { tap } = board(6, { pick: ["g3"] });
    expect(document.body.querySelector('[role="dialog"][data-attached-list]')).toBeNull();
    const summary = container.querySelector<HTMLButtonElement>("[data-equipment-summary]")!;
    expect(summary.getAttribute("aria-label")).toBe("6 Equipment");
    expect(summary.getAttribute("data-target")).toBe("target");
    expect(summary.getAttribute("data-pick")).toBe("eligible");
    expect(summary.getAttribute("aria-expanded")).toBe("false");
    act(() => summary.click());
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][data-attached-list]')!;
    expect(dialog).not.toBeNull();
    const target = dialog.querySelector<HTMLButtonElement>(
      'button[aria-label^="Choose Gear 3, gear"][data-pick="eligible"]',
    );
    expect(target).not.toBeNull();
    expect(target!.getAttribute("data-target")).toBe("target");
    expect(dialog.querySelectorAll('button[data-pick="eligible"]')).toHaveLength(1);
    expect(dialog.querySelectorAll('button[data-pick="eligible"]')[0]).toBe(target);
    act(() => target!.click());
    expect(tap).toHaveBeenCalledWith("g3");
    // The other Equipment keep their own preview.
    const other = dialog.querySelector<HTMLButtonElement>(
      `button[aria-label="View ${gear(1).label}"]`,
    );
    expect(other).not.toBeNull();
    act(() => other!.click());
    expect(
      document
        .querySelector<HTMLElement>('[role="dialog"][aria-label$="large preview"]')
        ?.getAttribute("aria-label"),
    ).toBe("Gear 1, large preview");
  });

  it("closes by Close, Escape or outside tap and returns focus to the summary", () => {
    board(4);
    const summary = container.querySelector<HTMLButtonElement>('button[aria-label="4 Equipment"]')!;
    act(() => summary.click());
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][data-attached-list]')!;
    expect(dialog).not.toBeNull();
    act(() => {
      dialog.querySelector<HTMLButtonElement>('button[aria-label="Close Equipment list"]')!.click();
    });
    expect(document.body.querySelector('[role="dialog"][data-attached-list]')).toBeNull();
    expect(document.activeElement).toBe(summary);
    act(() => summary.click());
    expect(document.body.querySelector('[role="dialog"][data-attached-list]')).not.toBeNull();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.body.querySelector('[role="dialog"][data-attached-list]')).toBeNull();
    expect(document.activeElement).toBe(summary);
    act(() => summary.click());
    expect(document.body.querySelector('[role="dialog"][data-attached-list]')).not.toBeNull();
    act(() => {
      document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
    });
    expect(document.body.querySelector('[role="dialog"][data-attached-list]')).toBeNull();
  });
});
