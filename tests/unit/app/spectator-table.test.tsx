// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Table } from "@/components/table/Table";
import { buildTableView } from "@/lib/sim/client";
import { createScenarioController } from "@/lib/sim/client/scenarios";
import { projectSpectatorState } from "@/lib/sim/engine";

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

function spectatorView(id: "gear-combat" | "showdown") {
  const controller = createScenarioController(id);
  const state = projectSpectatorState(controller.getState());
  return buildTableView(state, controller.defs, "p1", undefined, {
    opponentName: "Player 2",
    spectator: true,
  });
}

describe("spectator table view", () => {
  it("neutralizes the table model labels for a spectator", () => {
    const view = spectatorView("showdown");
    expect(view.you.title).toBe("Player 1");
    expect(view.opponent.title).toBe("Player 2");
    expect(view.turnText).not.toMatch(/\bYou\b|\bYour\b|\bOpponent\b/);
    for (const battlefield of view.battlefields) {
      expect(battlefield.statusText).not.toMatch(/\bYou\b|\byou\b|\bOpponent\b/);
      expect(battlefield.showdownDetail ?? "").not.toMatch(/\bYou\b|\bOpponent\b/);
    }
  });

  it("renders the real board read-only with gear, runes, battlefields and neutral names", () => {
    const view = spectatorView("gear-combat");
    act(() => root.render(<Table table={view} spectator />));
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("Player 1");
    expect(text).toContain("Player 2");
    expect(text).not.toMatch(/\bYou\b/);
    expect(text).not.toMatch(/\bYour\b/);
    expect(text).not.toMatch(/\bOpponent\b/);
    expect(container.querySelector('[data-testid="table"]')).not.toBeNull();
    expect(container.querySelector('[data-area="you"]')).not.toBeNull();
    expect(container.querySelector('[data-area="opponent"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-area="battlefield"]').length).toBeGreaterThan(0);
    expect(container.querySelector('[aria-label="Player 1: Runes"]')).not.toBeNull();
    // #929: both hands are open and legible.
    for (const name of ["Cards in Player 1's hand", "Cards in Player 2's hand"]) {
      const hand = container.querySelector(`[aria-label="${name}"]`);
      expect(hand, name).not.toBeNull();
      expect(hand!.querySelectorAll("li").length).toBeGreaterThan(0);
      expect(hand!.querySelector(".cardBack")).toBeNull();
    }
    // Gear on the board (equipped to a unit or loose) is visible read-only.
    expect(
      container.querySelector('[data-area="battlefield"] [data-card-type="gear"]'),
    ).not.toBeNull();
    // Nothing on the board is an action button: only large-preview buttons remain.
    for (const button of container.querySelectorAll('[data-testid="table"] button')) {
      expect(button.getAttribute("aria-label") ?? "").toMatch(/^(View |Preview |View battlefield)/);
    }
  });
});
