// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { MatchTable } from "@/app/practice/match-table";
import { createPracticeController } from "@/app/practice/practice-params";
import {
  BOARD_TEXT_SCALE_DEFAULT,
  BOARD_TEXT_SCALE_STORAGE_KEY,
} from "@/components/table/board-text-scale";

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

function render() {
  const controller = createPracticeController({ kind: "scenario", id: "main-phase" });
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchTable sourceLabel="Scenario" />
      </MatchProvider>,
    ),
  );
}

function slider(): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('[data-testid="board-text-scale"]');
  if (input === null) throw new Error("slider missing");
  return input;
}

function table(): HTMLElement {
  const element = container.querySelector<HTMLElement>('[data-testid="table"]');
  if (element === null) throw new Error("table missing");
  return element;
}

describe("board text size control", () => {
  it("shows the readable default, applies it to the table and exposes aria-valuetext", () => {
    render();
    expect(table().style.getPropertyValue("--board-text-scale")).toBe(
      String(BOARD_TEXT_SCALE_DEFAULT / 100),
    );
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!.click());
    const input = slider();
    expect(input.value).toBe(String(BOARD_TEXT_SCALE_DEFAULT));
    expect(input.getAttribute("aria-valuetext")).toBe(`${BOARD_TEXT_SCALE_DEFAULT}%`);
    expect(input.labels?.[0]?.textContent).toBe("Text size");
    expect(container.querySelector('[data-testid="board-text-scale-value"]')?.textContent).toBe(
      `${BOARD_TEXT_SCALE_DEFAULT}%`,
    );
  });

  it("updates the table live, persists to localStorage and restores after a remount", () => {
    render();
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!.click());
    const input = slider();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "160");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(table().style.getPropertyValue("--board-text-scale")).toBe("1.6");
    expect(input.getAttribute("aria-valuetext")).toBe("160%");
    expect(window.localStorage.getItem(BOARD_TEXT_SCALE_STORAGE_KEY)).toBe("160");

    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(table().style.getPropertyValue("--board-text-scale")).toBe("1.6");
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!.click());
    expect(slider().value).toBe("160");
  });
});
