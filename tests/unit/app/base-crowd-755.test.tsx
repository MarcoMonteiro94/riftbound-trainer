// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CardList } from "@/components/table/Card";
import { unitStackKey } from "@/components/table/unit-stack";
import { buildTableView } from "@/lib/sim/client";
import { createScenarioController } from "@/lib/sim/client/scenarios";
import { projectState } from "@/lib/sim/engine";

// #755/#977: a Base cheia (Gears, uma Unit e tokens) mantém cada cópia separada, sem pilha "×N".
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

function crowd() {
  const c = createScenarioController("base-crowd-755");
  const view = buildTableView(projectState(c.getState(), "p1"), c.defs, "p1");
  return { c, view };
}

describe("the base-crowd-755 scenario", () => {
  it("leaves p1 with 10+ objects in the Base and a rune pick open over 6 exhausted runes", () => {
    const { c, view } = crowd();
    expect(view.you.base.length).toBeGreaterThanOrEqual(10);
    const pending = c.getState().pendingDecision;
    expect(pending?.kind).toBe("chooseObjects");
    expect(view.you.runes.filter((r) => r.exhausted).length).toBe(6);
  });

  it("renders every copy separately in the wide Base row, never piled under ×N", () => {
    const { view } = crowd();
    const base = view.you.base;
    const keys = new Set(base.map(unitStackKey));
    expect(keys.size).toBeLessThan(base.length);
    act(() => root.render(<CardList cards={base} size="board" fan stack="group" />));
    expect(container.querySelectorAll("[data-unit-stack]")).toHaveLength(0);
    expect(container.querySelectorAll("li[data-stacked]")).toHaveLength(0);
    expect(container.querySelector("ul")?.getAttribute("data-wide")).toBe("rows");
    expect(container.querySelectorAll("li")).toHaveLength(base.length);
  });

  it("marks a Base that has fewer than 4 objects as a short row, still without piles", () => {
    const { view } = crowd();
    act(() =>
      root.render(<CardList cards={view.you.base.slice(0, 3)} size="board" fan stack="group" />),
    );
    expect(container.querySelectorAll("[data-unit-stack]")).toHaveLength(0);
    expect(container.querySelector("ul")?.hasAttribute("data-wide")).toBe(false);
  });
});
