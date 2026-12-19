// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { MatchTable } from "@/app/practice/match-table";
import { createPracticeController } from "@/app/practice/practice-params";

// #959: no celular, a decisão de descarte da própria mão usa a barra `data-from-hand`
// (que no CSS sobe para o topo e deixa a mão livre) e tocar uma carta da mão a escolhe.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
const original = window.matchMedia;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query.includes("899.98px"),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  Object.defineProperty(window, "matchMedia", { configurable: true, value: original });
});

describe("hand discard on a phone (#959)", () => {
  it("marks the decision bar data-from-hand and selects a card when its hand pick is tapped", async () => {
    const controller = createPracticeController({ kind: "scenario", id: "decision-fallback" });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchTable sourceLabel="Scenario" />
        </MatchProvider>,
      ),
    );
    await act(async () => {});

    const sheet = container.querySelector<HTMLElement>('[data-testid="decision"]')!;
    expect(sheet.dataset.fromHand).toBe("true");
    expect(sheet.dataset.modal).toBe("true");
    expect(sheet.getAttribute("role")).toBe("dialog");

    const picks = container.querySelectorAll<HTMLElement>('[data-area="hand"] [data-pick]');
    expect(picks.length).toBeGreaterThan(0);
    act(() => picks[0]!.click());
    expect(sheet.querySelector('[data-testid="objects-counter"]')?.textContent).toBe(
      "1 of 1 chosen",
    );
    const confirm = [...sheet.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Confirm",
    )!;
    expect(confirm.disabled).toBe(false);
  });
});
