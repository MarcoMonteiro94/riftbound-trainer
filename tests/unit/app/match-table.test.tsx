// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { MatchTable } from "@/app/practice/match-table";
import { createPracticeController } from "@/app/practice/practice-params";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function renderTable(setup: Parameters<typeof createPracticeController>[0], label: string) {
  const controller = createPracticeController(setup);
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchTable sourceLabel={label} />
      </MatchProvider>,
    ),
  );
  return controller;
}

const table = () => container.querySelector<HTMLElement>('[data-testid="match-table"]');

describe("MatchTable", () => {
  it("exposes the state's seq on the table root", () => {
    const controller = renderTable({ kind: "scenario", id: "main-phase" }, "Scenario main-phase");
    expect(table()?.dataset.seq).toBe(String(controller.getState().seq));
  });

  it("follows the match: a dispatch updates data-seq", () => {
    const controller = renderTable({ kind: "scenario", id: "main-phase" }, "Scenario main-phase");
    const before = controller.getState().seq;
    act(() => {
      expect(controller.dispatch({ type: "endTurn", seat: "p1" }).ok).toBe(true);
    });
    expect(table()?.dataset.seq).toBe(String(before + 1));
  });

  it("has every area of the table", () => {
    renderTable({ kind: "seed", seed: 1 }, "Seed 1");
    for (const area of ["opponent", "battlefields", "you", "hand", "panel"]) {
      expect(container.querySelector(`[data-area="${area}"]`), area).not.toBeNull();
    }
    for (const section of ["Chain", "Decision", "Turn log"]) {
      expect(container.querySelector('[data-area="panel"]')?.textContent).toContain(section);
    }
  });

  it("draws one battlefield slot per battlefield in play", () => {
    const controller = renderTable({ kind: "seed", seed: 1 }, "Seed 1");
    expect(container.querySelectorAll('[data-area="battlefield"]')).toHaveLength(
      controller.getState().battlefields.length,
    );
  });

  it("shows where the match came from and its phase", () => {
    renderTable({ kind: "seed", seed: 1 }, "Seed 1");
    const header = container.querySelector("header")?.textContent ?? "";
    expect(header).toContain("Seed 1");
    expect(header).toContain("Mulligan");
  });

  it("names the turn once the game started", () => {
    renderTable({ kind: "scenario", id: "opponent-turn" }, "Scenario opponent-turn");
    const header = container.querySelector("header")?.textContent ?? "";
    expect(header).toContain("Turn 2");
    expect(header).toContain("Opponent");
  });
});

it("connects the practice hand to the table's legal play controls", () => {
  renderTable({ kind: "scenario", id: "main-three-runes" }, "Scenario main-three-runes");
  expect(container.querySelector('button[aria-label^="Select a-unit-2"]')).not.toBeNull();
});
