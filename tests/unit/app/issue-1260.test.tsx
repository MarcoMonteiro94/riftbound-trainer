// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Card } from "@/components/table/Card";
import { buildTableView } from "@/lib/sim/client";
import { createScenarioController } from "@/lib/sim/client/scenarios";
import { projectState } from "@/lib/sim/engine";

// #1260: a stunned unit shows a readable not-color-only badge on the board; the
// badge goes away with the status and works for either owner and turn state.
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

function cards() {
  const controller = createScenarioController("base-fan-1244");
  const view = buildTableView(projectState(controller.getState(), "p1"), controller.defs, "p1");
  return view.you.base;
}

describe("#1260 stunned board indicator", () => {
  for (const owner of ["p1", "p2"] as const) {
    it(`shows the Stunned badge for a ready or exhausted unit of ${owner}`, () => {
      const [ready, exhausted] = cards();
      for (const base of [ready!, exhausted!]) {
        const card = { ...base, owner, stunned: true, label: `${base.label}, stunned` };
        act(() => root.render(<Card card={card} />));
        const badge = container.querySelector("[data-stunned-badge]");
        expect(badge, `${base.name} (${card.exhausted ? "exhausted" : "ready"})`).not.toBeNull();
        expect(badge?.textContent).toContain("Stunned");
        expect(badge?.querySelector("svg")).not.toBeNull();
        const node = container.querySelector("[data-stunned]");
        expect(node).not.toBeNull();
        expect(node?.getAttribute("aria-label")).toContain("stunned");
      }
    });
  }

  it("removes the badge when the stun ends", () => {
    const [ready] = cards();
    const stunned = { ...ready!, stunned: true, label: `${ready!.label}, stunned` };
    act(() => root.render(<Card card={stunned} />));
    expect(container.querySelector("[data-stunned-badge]")).not.toBeNull();
    const calm = { ...ready!, stunned: false };
    act(() => root.render(<Card card={calm} />));
    expect(container.querySelector("[data-stunned-badge]")).toBeNull();
    expect(container.querySelector("[data-stunned]")).toBeNull();
  });

  it("keeps the badge out of the card content (sibling of the card inside its control)", () => {
    const [ready] = cards();
    act(() =>
      root.render(<Card card={{ ...ready!, stunned: true, label: `${ready!.label}, stunned` }} />),
    );
    const badge = container.querySelector("[data-stunned-badge]")!;
    const card = container.querySelector("[role=img]")!;
    expect(badge.parentElement).toBe(card.parentElement);
    expect(card.contains(badge)).toBe(false);
  });
});
