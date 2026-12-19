// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CardList } from "@/components/table/Card";
import { baseIsWide } from "@/components/table/unit-stack";
import { buildTableView } from "@/lib/sim/client";
import { createScenarioController } from "@/lib/sim/client/scenarios";
import { projectState } from "@/lib/sim/engine";

// #761: a Base with 6+ different objects (no piles) gets a wide row of its own, never overlapped.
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

describe("baseIsWide", () => {
  it("is false below 4 cards and true from 4", () => {
    expect(baseIsWide(3)).toBe(false);
    expect(baseIsWide(4)).toBe(true);
    expect(baseIsWide(12)).toBe(true);
  });
});

describe("the base-units-761 scenario", () => {
  function setup() {
    const c = createScenarioController("base-units-761");
    const view = buildTableView(projectState(c.getState(), "p1"), c.defs, "p1");
    return { c, view };
  }

  it("leaves p1 with 6+ different units, Gears and a token in the Base", () => {
    const { view } = setup();
    const names = new Set(view.you.base.map((card) => card.name));
    expect(names.size).toBeGreaterThanOrEqual(6);
    expect(names.has("Hand Hammer")).toBe(true);
    expect(names.has("Sand Soldier")).toBe(true);
    expect(view.you.base.length).toBeGreaterThanOrEqual(10);
  });

  it("renders distinct objects as a wide row without piles", () => {
    const { view } = setup();
    const seen = new Set<string>();
    const distinct = view.you.base.filter((card) => !seen.has(card.name) && seen.add(card.name));
    act(() => root.render(<CardList cards={distinct} size="board" fan stack="group" />));
    const ul = container.querySelector("ul");
    expect(ul?.getAttribute("data-wide")).toBe("rows");
  });

  it("keeps duplicate units side by side in the wide Base row (#977), never piled", () => {
    const { view } = setup();
    act(() => root.render(<CardList cards={view.you.base} size="board" fan stack="group" />));
    expect(container.querySelector("ul")?.getAttribute("data-wide")).toBe("rows");
    expect(container.querySelectorAll("[data-unit-stack]")).toHaveLength(0);
    expect(container.querySelectorAll("li[data-stacked]")).toHaveLength(0);
    expect(container.querySelectorAll("li")).toHaveLength(view.you.base.length);
    act(() =>
      root.render(<CardList cards={view.you.base.slice(0, 3)} size="board" fan stack="group" />),
    );
    expect(container.querySelector("ul")?.hasAttribute("data-wide")).toBe(false);
  });
});
