// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import { PlayTable } from "@/components/table/PlayTable";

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
function button(name: string) {
  const found = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.getAttribute("aria-label")?.startsWith(name) || el.textContent === name,
  );
  expect(found, name).toBeDefined();
  return found!;
}
function detail() {
  return container.querySelector<HTMLElement>('[data-testid="card-detail"]');
}

describe("unplayable card detail", () => {
  it("opens the card detail with the engine reason and next step on click", () => {
    const c = render();
    const before = c.getState();
    const expensive = button("Select a-unit-6");
    expect(expensive.getAttribute("aria-disabled")).toBe("true");
    expect(expensive.disabled).toBe(false);
    act(() => expensive.click());
    expect(c.getState()).toBe(before);
    const surface = detail();
    expect(surface).not.toBeNull();
    expect(surface!.textContent).toContain("a-unit-6");
    expect(surface!.querySelector('[data-testid="unplayable-reason"]')?.textContent).toBe(
      "Insufficient runes",
    );
    expect(surface!.querySelector('[data-testid="unplayable-next-step"]')?.textContent).toBe(
      "You get runes at the start of your turn. End the turn to continue.",
    );
    expect(container.querySelector('[aria-label^="Play here:"]')).toBeNull();
  });

  it("opens on keyboard focus and closes with Escape", () => {
    render();
    const expensive = button("Select a-unit-6");
    act(() => expensive.focus());
    expect(detail()).not.toBeNull();
    act(() => {
      expensive.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(detail()).toBeNull();
  });

  it("a touch tap on an unplayable hand card opens only the detail, not a peek", () => {
    render();
    const expensive = button("Select a-unit-6");
    const card = expensive.querySelector<HTMLElement>("[data-card-id]")!;
    const pointer = (type: string) =>
      act(() => {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true });
        Object.defineProperty(event, "pointerType", { value: "touch" });
        card.dispatchEvent(event);
      });
    pointer("pointerdown");
    pointer("pointerup");
    act(() => card.click());
    expect(detail()).not.toBeNull();
    expect(document.querySelector('[data-testid="card-preview"]')).toBeNull();
  });

  it("names the next step for other reasons", () => {
    render(createScenarioController("opponent-turn"));
    const unplayable = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (el) => el.getAttribute("aria-disabled") === "true",
    );
    expect(unplayable).toBeDefined();
    act(() => unplayable!.click());
    expect(detail()!.querySelector('[data-testid="unplayable-reason"]')?.textContent).toBe(
      "No Priority",
    );
    expect(detail()!.querySelector('[data-testid="unplayable-next-step"]')?.textContent).toBe(
      "Wait for the opponent to act or pass Priority.",
    );
    act(() => button("Close card details").click());
    expect(detail()).toBeNull();
  });
});
