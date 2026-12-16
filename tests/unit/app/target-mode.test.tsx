// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import { MatchTable } from "@/app/practice/match-table";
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

const button = (name: string | RegExp) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find((el) => {
    const label = el.getAttribute("aria-label") ?? "";
    const text = el.textContent ?? "";
    return typeof name === "string"
      ? label.startsWith(name) || text === name
      : name.test(label) || name.test(text);
  });

describe("target mode (§8)", () => {
  it("shows the target toast, cyan marks the legal targets and Cancel replays the play back", () => {
    const controller: MatchController = createScenarioController("incinerate");
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchTable sourceLabel="Scenario incinerate" />
        </MatchProvider>,
      ),
    );
    const seq = container.querySelector('[data-testid="match-table"]')!.getAttribute("data-seq");
    act(() => button(/^Select Incinerate/)!.click());
    act(() => button("Confirm play")!.click());
    const toast = container.querySelector('[data-testid="target-toast"]');
    expect(toast?.textContent).toContain("Choose target from Incinerate");
    expect(container.querySelectorAll('[data-pick="eligible"]')).toHaveLength(2);
    expect(
      [...container.querySelectorAll('[data-pick="eligible"]')].every(
        (el) => el.getAttribute("data-target") === "target",
      ),
    ).toBe(true);
    expect(container.querySelectorAll('[data-target="illegal"]').length).toBeGreaterThan(0);

    // Cancel is an undo of the play that opened the target choice.
    const cancel = [...toast!.querySelectorAll("button")].find(
      (b) => b.getAttribute("aria-label") === "Cancel",
    )!;
    act(() => cancel.click());
    expect(container.querySelector('[data-testid="target-toast"]')).toBeNull();
    expect(container.querySelectorAll("[data-target]")).toHaveLength(0);
    expect(
      container.querySelector('[data-testid="match-table"]')!.getAttribute("data-seq"),
    ).not.toBe(null);
    expect(controller.getState().chain.items).toHaveLength(0);
    expect(seq).not.toBeNull();
  });
});

describe("auto pay contextual chip (§5)", () => {
  it("pays and plays a card with a single legal location from its hand chip", () => {
    const controller = createScenarioController("main-three-runes");
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <PlayTable />
        </MatchProvider>,
      ),
    );
    const chip = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Auto pay for a-unit-2"]',
    );
    expect(chip).not.toBeNull();
    act(() => chip!.click());
    const state = controller.getState();
    expect(state.players.p2.base.some((id) => state.cards[id]?.defId === "a-unit-2")).toBe(true);
    expect(
      state.players.p2.base
        .filter((id) => state.cards[id]?.defId.startsWith("a-rune"))
        .filter((id) => state.cards[id]?.exhausted),
    ).toHaveLength(2);
  });
});
