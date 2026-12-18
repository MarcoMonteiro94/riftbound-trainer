// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CardList } from "@/components/table/Card";
import { groupByKey, unitStackKey } from "@/components/table/unit-stack";
import { buildTableView } from "@/lib/sim/client";
import { createScenarioController } from "@/lib/sim/client/scenarios";
import { projectState } from "@/lib/sim/engine";

// #755: a Base cheia (Gears, uma Unit e tokens) agrupa objetos iguais sob um contador "×N".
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

describe("groupByKey", () => {
  it("brings equal keys together in order of first appearance", () => {
    expect(groupByKey(["a", "b", "a", "c", "b", "a"], (x) => x)).toEqual([
      "a",
      "a",
      "a",
      "b",
      "b",
      "c",
    ]);
  });

  it("keeps a card without a key where it is", () => {
    const keyOf = (x: string) => (x === "?" ? null : x);
    expect(groupByKey(["a", "?", "a", "?"], keyOf)).toEqual(["a", "a", "?", "?"]);
  });
});

describe("the base-crowd-755 scenario", () => {
  it("leaves p1 with 10+ objects in the Base and a rune pick open over 6 exhausted runes", () => {
    const { c, view } = crowd();
    expect(view.you.base.length).toBeGreaterThanOrEqual(10);
    const pending = c.getState().pendingDecision;
    expect(pending?.kind).toBe("chooseObjects");
    expect(view.you.runes.filter((r) => r.exhausted).length).toBe(6);
  });

  it("groups the identical Base objects under a ×N counter", () => {
    const { view } = crowd();
    const base = view.you.base;
    const keys = new Set(base.map(unitStackKey));
    expect(keys.size).toBeLessThan(base.length);
    act(() => root.render(<CardList cards={base} size="board" fan stack="group" />));
    const counters = [...container.querySelectorAll("[data-unit-stack]")].map(
      (el) => el.textContent,
    );
    expect(counters.length).toBeGreaterThan(0);
    // A counter is the size of its pile: they add up to every card of a pile.
    const sizes = counters.map((text) => Number(text?.slice(1)));
    const piles = new Map<string | null, number>();
    for (const card of base)
      piles.set(unitStackKey(card), (piles.get(unitStackKey(card)) ?? 0) + 1);
    expect([...sizes].sort()).toEqual([...piles.values()].filter((n) => n > 1).sort());
    // Every card is still in the DOM, only piled.
    expect(container.querySelectorAll("li")).toHaveLength(base.length);
  });

  it("does not group a Base that has fewer than 4 objects", () => {
    const { view } = crowd();
    act(() =>
      root.render(<CardList cards={view.you.base.slice(0, 3)} size="board" fan stack="group" />),
    );
    expect(container.querySelectorAll("[data-unit-stack]")).toHaveLength(0);
  });
});
