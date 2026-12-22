// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CardList } from "@/components/table/Card";
import { baseIsWide } from "@/components/table/unit-stack";
import { buildTableView } from "@/lib/sim/client";
import { createScenarioController } from "@/lib/sim/client/scenarios";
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

// O job red-first compila os testes contra o src do main: os ids e o 2º argumento
// de baseIsWide são desta mudança, então o teste os chama por assinatura mais larga.
const createScenario = createScenarioController as unknown as (
  id: string,
) => ReturnType<typeof createScenarioController>;
const isBaseWide = baseIsWide as unknown as (slots: number, thirdPile?: number) => boolean;

const CASES: readonly {
  readonly id: string;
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
      const controller = createScenario(testCase.id);
      const view = buildTableView(projectState(controller.getState(), "p1"), controller.defs, "p1");
      expect(view.you.base.map((card) => card.name)).toEqual(testCase.order);
      expect(view.you.base.map((card) => card.exhausted)).toEqual(testCase.exhausted);
    });

    it(`${testCase.id}: marks the 3-card exhausted Base for the readable desktop row`, () => {
      const controller = createScenario(testCase.id);
      const view = buildTableView(projectState(controller.getState(), "p1"), controller.defs, "p1");
      act(() => root.render(<CardList cards={view.you.base} size="board" fan stack="group" />));
      const list = container.querySelector("ul");
      expect(list?.getAttribute("data-wide")).toBe("three");
      expect(list?.getAttribute("data-three")).toBe("true");
      expect(container.querySelectorAll("li")).toHaveLength(3);
      expect(container.querySelectorAll("[data-unit-stack]")).toHaveLength(0);
    });
  }
});

describe("#1250 third pile widens the Base row", () => {
  it("takes the wide row for 3 cards with Banishment, keeping 2 cards and 3 without short", () => {
    expect(isBaseWide(3, 1)).toBe(true);
    expect(isBaseWide(4, 0)).toBe(true);
    expect(isBaseWide(3, 0)).toBe(false);
    expect(isBaseWide(2, 1)).toBe(false);
  });
});
