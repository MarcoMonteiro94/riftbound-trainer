// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MatchTable } from "@/app/practice/match-table";
import { MatchProvider } from "@/lib/sim/client/react";
import {
  createMatchController,
  createScenarioController,
  SCENARIOS,
  type MatchController,
} from "@/lib/sim/client";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { passResolves } from "@/components/table/ChainPanel";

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
function render(controller: MatchController) {
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchTable sourceLabel="Test" />
      </MatchProvider>,
    ),
  );
  const setup = container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]');
  if (setup && setup.getAttribute("aria-expanded") !== "true") act(() => setup.click());
}
function button(label: string) {
  const result = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
  expect(result, label).toBeDefined();
  return result!;
}
/** Pin the screen to its seat: turn off the hot-seat auto-switch (#123). */
function stayOnSeat() {
  const input = [...container.querySelectorAll("label")]
    .find((l) => l.textContent?.includes("Switch to the player who acts"))!
    .querySelector("input")!;
  act(() => input.click());
}
it("ends the turn with the legal intent, then disables the action for the former turn player", () => {
  const controller = createScenarioController("main-phase");
  render(controller);
  stayOnSeat();
  act(() => button("End Turn").click());
  expect(controller.getState().turn.turnPlayer).toBe("p2");
  expect(container.textContent).toContain("Opponent's turn");
  expect(button("End Turn").disabled).toBe(true);
});
it("shows the spell and passes Priority through both seats before resolving", async () => {
  const controller = createScenarioController("spell-on-chain");
  render(controller);
  expect(container.textContent).toContain("Closed · Neutral");
  expect(container.textContent).toContain("Controller: You");
  expect(container.querySelector('[aria-label="Chain items"]')?.textContent).toContain("a-spell");
  // #594: the owner holds Priority over their own spell, so the button reads Resolve.
  expect(container.querySelector('[data-testid="chain-action"]')?.textContent).toBe("Resolve");
  act(() => button("Resolve").click());
  expect(controller.getState().chain.items).toHaveLength(1);
  expect(controller.getState().chain.priority).toBe("p2");
  // Hot-seat: Priority went to p2 and the screen followed it.
  expect(container.textContent).toContain("Priority: You");
  expect(container.textContent).toContain("Controller: Opponent");
  // #1295: the shared 500ms lock ignores a click right after the action swaps.
  act(() => button("Resolve").click());
  expect(controller.getState().chain.items).toHaveLength(1);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 520));
  });
  // #537: the last pass resolves the item, so the button says so.
  act(() => button("Resolve").click());
  expect(controller.getState().chain.items).toHaveLength(0);
  expect(container.textContent).toContain("Nothing on the chain.");
});
it("passes Focus during a Showdown", () => {
  const controller = createScenarioController("showdown");
  render(controller);
  stayOnSeat();
  expect(container.textContent).toContain("Open · Showdown");
  expect(container.textContent).toContain("Focus: You");
  act(() => button("Pass Focus").click());
  expect(controller.getState().showdown?.focus).toBe("p2");
  expect(button("Pass Focus").disabled).toBe(true);
});
it("keeps the chain list closed when a spell arrives, and opens and closes it on demand", () => {
  const controller = createScenarioController("main-phase");
  render(controller);
  expect(button("Show chain").getAttribute("aria-expanded")).toBe("false");
  act(() => {
    controller.dispatch({
      type: "playCard",
      seat: "p1",
      cardId: "c73",
      payWith: [{ runeId: "c78", ability: "exhaust" }],
    });
  });
  // #474: on a phone the chain is a small floating card, never opened for you.
  expect(button("Show chain").getAttribute("aria-expanded")).toBe("false");
  act(() => button("Show chain").click());
  expect(button("Hide chain").getAttribute("aria-expanded")).toBe("true");
  act(() => button("Hide chain").click());
  expect(button("Show chain").getAttribute("aria-expanded")).toBe("false");
});

it("lists every item of a chain of 3", () => {
  render(createScenarioController("chain-stack"));
  const list = container.querySelector('[aria-label="Chain items"]')!;
  expect(list.querySelectorAll("li")).toHaveLength(3);
  expect(container.querySelector('[data-testid="chain-state"]')!.textContent).toBe(
    "Closed · Neutral",
  );
});

it("disables the action for the seat without Priority", () => {
  const controller = createScenarioController("spell-on-chain");
  render(controller);
  act(() => button("Player 2").click());
  expect(button("Pass").disabled).toBe(true);
  expect(container.textContent).toContain("Priority: Opponent");
});

it("offers Pass for a turn-walk trigger in the Beginning Phase (#163)", () => {
  // a-unit-2 gains "At the start of your Beginning Phase, draw 1".
  const defs = {
    ...DECK_DEFS,
    "a-unit-2": {
      ...DECK_DEFS["a-unit-2"]!,
      abilities: [
        {
          id: "atStart",
          kind: "triggered",
          trigger: { event: "stepStarted", step: "beginning", player: "you" },
          effect: { kind: "draw", amount: 1 },
        },
      ],
    },
  } as typeof DECK_DEFS;
  const showdown = SCENARIOS.showdown;
  // The showdown prefix without its last intent: p1 played a-unit-2, both ended a turn.
  const intents = showdown.intents.slice(0, -1);
  const controller = createMatchController({
    config: showdown.config,
    defs,
    viewer: "p1",
    initialIntents: intents,
  });
  const state = controller.getState();
  expect(state.turn.phase).toBe("beginning");
  expect(state.chain.items).toHaveLength(1);
  render(controller);
  expect(container.textContent).toContain("Closed · Neutral");
  expect(container.textContent).toContain("Triggered ability");
  // #594: p1 owns the trigger and holds Priority: their pass lets it resolve.
  expect(button("Resolve").disabled).toBe(false);
});

it("keeps the chain action and its engine error in the action dock", () => {
  const controller = createScenarioController("main-phase");
  render({
    ...controller,
    dispatch: () => ({
      ok: false,
      error: { code: "invalid_phase", message: "Cannot do that now." },
    }),
  });
  stayOnSeat();
  const dock = container.querySelector('[data-testid="chain-dock"]');
  expect(dock).not.toBeNull();
  expect(dock?.contains(button("End Turn"))).toBe(true);
  act(() => button("End Turn").click());
  const alert = dock?.querySelector('[role="alert"]');
  expect(alert?.textContent).toBe("Cannot do that now.");
});

// #594 (spec §7): "Resolve" while the owner of the top item holds Priority or
// once the other player has passed; "Pass" over the other player's item.
it("labels the pass Resolve for the owner holding Priority and Pass over the other player's item", () => {
  const item = (controller: "p1" | "p2") => ({ controller });
  expect(passResolves({ items: [item("p1")], priority: "p1", passes: [] }, "p1")).toBe(true);
  expect(passResolves({ items: [item("p2")], priority: "p1", passes: [] }, "p1")).toBe(false);
  expect(passResolves({ items: [item("p1")], priority: "p2", passes: ["p1"] }, "p2")).toBe(true);
  expect(passResolves({ items: [item("p2")], priority: "p1", passes: ["p2"] }, "p1")).toBe(true);
  // Without Priority the owner's button is not the one that resolves.
  expect(passResolves({ items: [item("p1")], priority: "p2", passes: ["p1"] }, "p1")).toBe(false);
  // The newest item decides: a response by the other player on top reads Pass.
  expect(passResolves({ items: [item("p1"), item("p2")], priority: "p1", passes: [] }, "p1")).toBe(
    false,
  );
  expect(passResolves({ items: [], priority: null, passes: [] }, "p1")).toBe(false);
});
