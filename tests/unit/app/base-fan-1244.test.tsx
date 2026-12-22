// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CardList } from "@/components/table/Card";
import { baseFanNeedsWide } from "@/components/table/unit-stack";
import { buildTableView } from "@/lib/sim/client";
import { createScenarioController, type ScenarioId } from "@/lib/sim/client/scenarios";
import { projectState } from "@/lib/sim/engine";

// #1244: a Base com 3 cartas (1 pronta + 2 exaustas) mantém o leque curto (sem data-wide)
// e cada variante de ordem das cartas monta o estado esperado.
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

const CASES: readonly {
  readonly id: ScenarioId;
  readonly order: readonly string[];
  readonly exhausted: readonly boolean[];
}[] = [
  {
    id: "base-fan-1244",
    order: ["Traveling Merchant", "Faithful Manufactor", "Mystic Poro"],
    exhausted: [false, true, true],
  },
  {
    id: "base-fan-1244-middle",
    order: ["Faithful Manufactor", "Traveling Merchant", "Mystic Poro"],
    exhausted: [true, false, true],
  },
  {
    id: "base-fan-1244-last",
    order: ["Faithful Manufactor", "Mystic Poro", "Traveling Merchant"],
    exhausted: [true, true, false],
  },
];

describe("#1244 Base fan with a ready unit beside exhausted units", () => {
  for (const testCase of CASES) {
    it(`${testCase.id}: renders the three cards in order with the expected exhaustion`, () => {
      const controller = createScenarioController(testCase.id);
      const view = buildTableView(projectState(controller.getState(), "p1"), controller.defs, "p1");
      expect(view.you.base.map((card) => card.name)).toEqual(testCase.order);
      expect(view.you.base.map((card) => card.exhausted)).toEqual(testCase.exhausted);
    });

    it(`${testCase.id}: keeps the short Base fan (not the wide row) with one slot per card`, () => {
      const controller = createScenarioController(testCase.id);
      const view = buildTableView(projectState(controller.getState(), "p1"), controller.defs, "p1");
      act(() => root.render(<CardList cards={view.you.base} size="board" fan stack="group" />));
      const list = container.querySelector("ul");
      expect(list?.hasAttribute("data-wide")).toBe(false);
      expect(container.querySelectorAll("li")).toHaveLength(3);
      expect(container.querySelectorAll("[data-unit-stack]")).toHaveLength(0);
    });
  }
});

describe("#1250 narrow Base fan measurement", () => {
  it("switches to the wide row only when the short fan needs 1.5x the band width", () => {
    expect(baseFanNeedsWide(313, 137)).toBe(true);
    expect(baseFanNeedsWide(249, 137)).toBe(true);
    expect(baseFanNeedsWide(313, 200)).toBe(true);
    expect(baseFanNeedsWide(313, 227)).toBe(false);
    expect(baseFanNeedsWide(188, 184)).toBe(false);
    expect(baseFanNeedsWide(249, 227)).toBe(false);
    expect(baseFanNeedsWide(0, 0)).toBe(false);
  });
});
