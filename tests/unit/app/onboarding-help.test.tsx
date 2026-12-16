// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { MatchTable } from "@/app/practice/match-table";
import { createPracticeController } from "@/app/practice/practice-params";
import { readSeenTips, SEEN_TIPS_KEY } from "@/lib/sim/client/onboarding-store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(setup: Parameters<typeof createPracticeController>[0]) {
  const controller = createPracticeController(setup);
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchTable sourceLabel="Scenario" />
      </MatchProvider>,
    ),
  );
  return controller;
}
function select<T extends Element>(selector: string): T | null {
  return container.querySelector<T>(selector);
}
function buttonByText(name: string) {
  return [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.textContent?.trim() === name,
  );
}

describe("onboarding tips", () => {
  it("shows the phase tip, dismisses it and remembers it in localStorage", () => {
    render({ kind: "scenario", id: "opening" });
    const tip = select<HTMLElement>('[data-testid="onboarding-tip"]');
    expect(tip?.textContent).toContain("Opening hand");
    act(() => buttonByText("Dismiss tip")!.click());
    expect(select('[data-testid="onboarding-tip"]')).toBeNull();
    expect(readSeenTips()).toContain("mulligan");
    expect(window.localStorage.getItem(SEEN_TIPS_KEY)).toContain("mulligan");
  });

  it("shows the first Main tip on turn 1 and keeps it dismissed after a remount", () => {
    render({ kind: "scenario", id: "main-phase" });
    const tip = select<HTMLElement>('[data-testid="onboarding-tip"]');
    expect(tip?.textContent).toContain("Your first turn");
    expect(tip?.textContent).toMatch(/Channel runes/);
    act(() => buttonByText("Dismiss tip")!.click());
    expect(select('[data-testid="onboarding-tip"]')).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    render({ kind: "scenario", id: "main-phase" });
    expect(select('[data-testid="onboarding-tip"]')).toBeNull();
  });
});

describe("match help", () => {
  it("Help opens the board overlay with the active tip; Glossary opens the drawer; Escape returns focus", () => {
    render({ kind: "scenario", id: "main-phase" });
    const help = [...container.querySelectorAll<HTMLButtonElement>("header button")].find(
      (el) => el.getAttribute("aria-label") === "Help",
    );
    expect(help).toBeDefined();
    act(() => {
      help!.focus();
      help!.click();
    });
    // #577: Help opens the board overlay first, with the current tip in its panel.
    const overlay = select<HTMLElement>('[data-testid="help-overlay"]');
    expect(overlay).not.toBeNull();
    expect(overlay!.getAttribute("role")).toBe("dialog");
    expect(overlay!.getAttribute("aria-modal")).toBe("true");
    expect(select('[data-testid="help-tip"]')?.textContent).toContain("Your first turn");
    expect(overlay!.querySelectorAll("[data-callout]").length).toBeGreaterThan(0);
    act(() => buttonByText("Glossary")!.click());
    expect(select('[data-testid="help-overlay"]')).toBeNull();
    const drawer = select<HTMLElement>('[data-testid="help-drawer"]');
    expect(drawer).not.toBeNull();
    expect(drawer!.getAttribute("role")).toBe("dialog");
    expect(drawer!.getAttribute("aria-modal")).toBe("true");
    for (const term of [
      "Base",
      "Battlefield",
      "Chain",
      "Showdown",
      "Priority",
      "Rune Pool",
      "Exhaust/Ready",
      "Victory Score",
    ]) {
      expect(drawer!.textContent).toContain(term);
    }
    expect(drawer!.textContent).toMatch(/How a turn flows/);
    expect(drawer!.querySelectorAll("ol li")).toHaveLength(6);
    expect(drawer!.contains(document.activeElement)).toBe(true);

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(select('[data-testid="help-drawer"]')).toBeNull();
    expect(document.activeElement).toBe(help);
  });

  it("Replay tips clears the seen state and brings the tip back", () => {
    render({ kind: "scenario", id: "main-phase" });
    act(() => buttonByText("Dismiss tip")!.click());
    expect(select('[data-testid="onboarding-tip"]')).toBeNull();
    const help = [...container.querySelectorAll<HTMLButtonElement>("header button")].find(
      (el) => el.getAttribute("aria-label") === "Help",
    )!;
    act(() => help.click());
    act(() => buttonByText("Replay tips")!.click());
    expect(select('[data-testid="help-overlay"]')).toBeNull();
    expect(readSeenTips()).toEqual([]);
    expect(select('[data-testid="onboarding-tip"]')?.textContent).toContain("Your first turn");
  });

  it("closes with the Close help button", () => {
    render({ kind: "scenario", id: "main-phase" });
    const help = [...container.querySelectorAll<HTMLButtonElement>("header button")].find(
      (el) => el.getAttribute("aria-label") === "Help",
    )!;
    act(() => {
      help.focus();
      help.click();
    });
    const close = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (el) => el.textContent?.trim() === "Close help",
    );
    act(() => close!.click());
    expect(select('[data-testid="help-overlay"]')).toBeNull();
    expect(document.activeElement).toBe(help);
  });
});
