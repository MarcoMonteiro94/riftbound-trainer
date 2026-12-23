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

describe("one tap on a single target (#579)", () => {
  const original = window.matchMedia;
  const phone = (matches: boolean) =>
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: matches && query.includes("899.98px"),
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

  for (const mobile of [false, true]) {
    it(`${mobile ? "phone" : "desktop"}: the tap confirms and puts the play on the chain, with no sheet over the hand`, () => {
      phone(mobile);
      const controller: MatchController = createScenarioController("incinerate");
      act(() =>
        root.render(
          <MatchProvider controller={controller}>
            <MatchTable sourceLabel="Scenario incinerate" />
          </MatchProvider>,
        ),
      );
      act(() => button(/^Select Incinerate/)!.click());
      act(() => button("Confirm play")!.click());
      expect(container.querySelector('[data-testid="target-toast"]')).not.toBeNull();
      const decision = container.querySelector('[data-testid="decision"]')!;
      // On a phone the toast is the prompt: no modal sheet, nothing made inert.
      expect(decision.getAttribute("data-modal")).toBeNull();
      if (mobile) expect(decision.getAttribute("data-target-sheet")).toBe("hidden");
      expect(container.querySelectorAll("[inert]")).toHaveLength(0);

      const target = container.querySelector<HTMLButtonElement>('[data-pick="eligible"]')!;
      const targetId = target.getAttribute("data-pick-id");
      act(() => target.click());
      const state = controller.getState();
      expect(state.pendingDecision).toBeNull();
      expect(container.querySelector('[data-testid="target-toast"]')).toBeNull();
      const item = state.chain.items.at(-1)!;
      expect(state.cards[item.sourceId!]?.defId).toBeDefined();
      expect(JSON.stringify(item)).toContain(String(targetId));
    });
  }
});

describe("friendly-only targets (#735)", () => {
  it("warns, counts the sides and asks for a second Confirm tap on the table", () => {
    const controller: MatchController = createScenarioController("disintegrate-friendlies");
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchTable sourceLabel="Scenario disintegrate-friendlies" />
        </MatchProvider>,
      ),
    );
    act(() => button(/^Select Disintegrate/)!.click());
    act(() => button("Confirm play")!.click());
    const toast = container.querySelector('[data-testid="target-toast"]')!;
    expect(toast.textContent).toContain("Choose target from Disintegrate");
    expect(container.querySelector('[data-testid="target-toast-sides"]')?.textContent).toBe(
      "2 friendly · 0 enemy",
    );
    expect(container.querySelector('[data-testid="target-toast-warning"]')?.textContent).toBe(
      "No enemy targets: only friendly targets are legal.",
    );
    expect(container.querySelectorAll('[data-pick="eligible"]')).toHaveLength(2);
    expect(container.querySelector('[data-testid="friendly-target-warning"]')).not.toBeNull();

    const target = container.querySelector<HTMLButtonElement>('[data-pick="eligible"]')!;
    const targetId = target.getAttribute("data-pick-id");
    act(() => target.click());
    // One tap only selects: the play waits for Confirm.
    expect(controller.getState().pendingDecision).not.toBeNull();
    expect(container.querySelector('[data-pick="chosen"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="target-toast"]')).not.toBeNull();
    const confirm = container.querySelector<HTMLButtonElement>('[data-testid="target-confirm"]')!;
    expect(confirm.disabled).toBe(false);
    act(() => confirm.click());
    const state = controller.getState();
    expect(state.pendingDecision).toBeNull();
    expect(container.querySelector('[data-testid="target-toast"]')).toBeNull();
    const item = state.chain.items.at(-1)!;
    expect(JSON.stringify(item.frame)).toContain(String(targetId));
  });
});

describe("Falling Star: both targets chosen while playing (#1390)", () => {
  it("keeps the table target mode for the second line and commits one spell item", () => {
    const controller: MatchController = createScenarioController("falling-star");
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchTable sourceLabel="Scenario falling-star" />
        </MatchProvider>,
      ),
    );
    act(() => button(/^Select Falling Star/)!.click());
    act(() => button("Confirm play")!.click());
    const toast = container.querySelector('[data-testid="target-toast"]');
    expect(toast?.textContent).toContain("Choose target from Falling Star");
    const first = container.querySelector<HTMLButtonElement>('[data-pick="eligible"]')!;
    const targetId = first.getAttribute("data-pick-id");
    expect(targetId).toBeTruthy();
    act(() => first.click());
    // The second target is still chosen while playing: the toast and the same
    // eligible unit stay available, and the play is not on the Chain yet.
    expect(controller.getState().pendingDecision).not.toBeNull();
    expect(controller.getState().chain.items).toHaveLength(0);
    expect(container.querySelector('[data-testid="target-toast"]')?.textContent).toContain(
      "Choose target from Falling Star",
    );
    const second = container.querySelector<HTMLButtonElement>(`[data-pick-id="${targetId}"]`)!;
    expect(second.getAttribute("data-pick")).toBe("eligible");
    act(() => second.click());
    const state = controller.getState();
    expect(state.pendingDecision).toBeNull();
    expect(state.chain.items).toHaveLength(1);
    expect(container.querySelector('[data-testid="target-toast"]')).toBeNull();
    expect(JSON.stringify(state.chain.items[0]!.frame)).toContain(String(targetId));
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
