// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController } from "@/lib/sim/client";
import { PlayTable } from "@/components/table/PlayTable";

// #1078: on a crowded battlefield the Play here target is a native, labelled button on
// its own top layer (the tinted frame does not take the pointer) and playing there works;
// outside targeting the frame is gone and the cards stay in the table.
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

function render() {
  const controller = createScenarioController("crowded-field-1078");
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <PlayTable />
      </MatchProvider>,
    ),
  );
  return controller;
}

const byLabel = (prefix: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find((el) =>
    el.getAttribute("aria-label")?.startsWith(prefix),
  ) ?? null;

describe("crowded battlefield Play here (#1078)", () => {
  it("offers no destination outside targeting while the crowded units stay on the table", () => {
    render();
    expect(container.querySelector("[data-play]")).toBeNull();
    expect(byLabel("Play here: ")).toBeNull();
    for (const name of ["Recruit", "Daring Poro", "Clockwork Keeper", "Sneaky Deckhand"]) {
      expect(
        [...container.querySelectorAll('[role="img"]')].some((el) =>
          el.getAttribute("aria-label")?.startsWith(`${name},`),
        ),
        name,
      ).toBe(true);
    }
    expect(
      container.querySelector('[aria-label="Facedown Zone at Bandle Scouts\' Academy"]'),
    ).not.toBeNull();
  });

  it("shows Play here over the crowded battlefield as a native button named after it", () => {
    render();
    const hand = container.querySelector<HTMLButtonElement>(
      '[data-area="hand"] button[aria-label^="Select Sneaky Deckhand"]',
    )!;
    expect(hand).not.toBeNull();
    act(() => hand.click());
    const here = byLabel("Play here: Bandle Scouts' Academy");
    expect(here).not.toBeNull();
    expect(here!.tagName).toBe("BUTTON");
    expect(here!.disabled).toBe(false);
    expect(here!.textContent).toBe("Play here");
    // The button lives inside the top-layer Play frame; the visible frame itself is
    // pointer-transparent so cards outside the button (e.g. own Facedown) keep their tap.
    const frame = here!.closest<HTMLElement>("[data-play]");
    expect(frame).not.toBeNull();
    expect(frame!.contains(here)).toBe(true);
  });

  it("playing at the crowded battlefield adds the unit there and drops the target afterwards", () => {
    const controller = render();
    const hand = container.querySelector<HTMLButtonElement>(
      '[data-area="hand"] button[aria-label^="Select Sneaky Deckhand"]',
    )!;
    act(() => hand.click());
    const before = controller.getState();
    const field = before.battlefields.find((bf) => before.cards[bf.card]?.defId === "a-bf-2")!;
    const countBefore = field.units.length;
    expect(countBefore).toBeGreaterThanOrEqual(8);
    act(() => byLabel("Play here: Bandle Scouts' Academy")!.click());
    const after = controller.getState();
    const next = after.battlefields.find((bf) => bf.card === field.card)!;
    expect(next.units.length).toBe(countBefore + 1);
    expect(next.units.some((id) => after.cards[id]?.defId === "a-crowd-hidden")).toBe(true);
    expect(after.players.p1.hand).toHaveLength(0);
    expect(container.querySelector("[data-play]")).toBeNull();
    expect(byLabel("Play here: ")).toBeNull();
    expect(
      container.querySelector('[aria-label="Battlefield Bandle Scouts\' Academy"]'),
    ).not.toBeNull();
  });
});
