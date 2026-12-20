// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import { PlayTable } from "@/components/table/PlayTable";

// #1045: on a phone, tapping a playable hand card selects it for the play and must
// not open the floating peek over the board and the "Play here" destinations; the
// card stays readable through the action bar's View card dialog and a long press.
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
function render(controller: MatchController = createScenarioController("main-three-runes")) {
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <PlayTable />
      </MatchProvider>,
    ),
  );
  return controller;
}
const button = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.getAttribute("aria-label")?.startsWith(name) || el.textContent === name,
  )!;
const preview = () => document.querySelector<HTMLElement>('[data-testid="card-preview"]');
/** jsdom has no PointerEvent: a MouseEvent with a touch pointerType. */
const pointer = (target: Element, type: string) =>
  act(() => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "pointerType", { value: "touch" });
    target.dispatchEvent(event);
  });
const tap = (target: Element) => {
  pointer(target, "pointerdown");
  pointer(target, "pointerup");
  act(() => void (target as HTMLElement).click());
};

describe("mobile card preview during play (#1045)", () => {
  it("a touch tap that selects a hand card does not open a peek over Play here", () => {
    const controller = render();
    const before = controller.getState();
    const select = button("Select a-unit-2");
    tap(select.querySelector<HTMLElement>("[data-card-id]")!);
    expect(controller.getState()).toBe(before);
    expect(container.querySelector('[data-testid="play-action"]')).not.toBeNull();
    expect(preview()).toBeNull();
    expect(button("Play here: Your Base")).toBeDefined();
  });

  it("the action bar keeps View card on touch, opening and closing the readable dialog", () => {
    render();
    tap(button("Select a-unit-2").querySelector<HTMLElement>("[data-card-id]")!);
    const view = container.querySelector<HTMLButtonElement>(
      '[data-testid="play-action"] button[aria-label="View card"]',
    )!;
    expect(view).not.toBeNull();
    act(() => view.click());
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.getAttribute("aria-label")).toBe("a-unit-2, large preview");
    expect(preview()?.textContent).toContain("a-unit-2");
    const close = document.querySelector<HTMLButtonElement>('button[aria-label="Close preview"]')!;
    expect(close).not.toBeNull();
    act(() => close.click());
    expect(preview()).toBeNull();
    // The selection and its Play here destination are still there after inspecting.
    expect(button("Play here: Your Base")).toBeDefined();
  });

  it("a tap on the board while choosing a target does not open a peek over the table", () => {
    render(createScenarioController("incinerate"));
    act(() => button("Select Incinerate").click());
    act(() => button("Confirm play").click());
    expect(container.querySelector('[data-testid="target-toast"]')).not.toBeNull();
    const target = container.querySelector<HTMLElement>(
      '[data-card-id][data-target="illegal"], [data-card-id]',
    )!;
    pointer(target, "pointerdown");
    pointer(target, "pointerup");
    expect(preview()).toBeNull();
  });
});
