// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController } from "@/lib/sim/client";
import { PlayTable } from "@/components/table/PlayTable";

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

const activateButton = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find((el) =>
    el.getAttribute("aria-label")?.endsWith(` · ${name}`),
  ) ?? null;

/** The tap on the card that opens its abilities: the ability toggle, or the Move toggle of a unit. */
const openCard = (name: string) =>
  act(() => {
    const toggle = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (el) =>
        /^(Abilities of|Move) /.test(el.getAttribute("aria-label") ?? "") &&
        (el.getAttribute("aria-label") ?? "").includes(name),
    );
    toggle!.click();
  });

function mount(id: "diana-legend" | "akali-empower") {
  const controller = createScenarioController(id);
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <PlayTable />
      </MatchProvider>,
    ),
  );
  return controller;
}

it("keeps the board free of ability buttons: a pip on the card, the button in its popover (#617)", () => {
  mount("diana-legend");
  expect(activateButton("Diana - Scorn of the Moon")).toBeNull();
  expect(container.querySelectorAll('[data-testid="ability-pip"]')).toHaveLength(1);
  openCard("Diana");
  const button = activateButton("Diana - Scorn of the Moon");
  expect(button?.getAttribute("aria-label")).toBe(
    "Activate: Add 1 Energy. Spend this Energy only during showdowns. (Exhaust) · Diana - Scorn of the Moon",
  );
  expect(button?.closest('[data-testid="play-action"]')).not.toBeNull();
  expect(button?.textContent).toBe("Activate");
});

it("offers the Legend's ability from its popover and dispatches it when clicked (#617)", () => {
  const controller = mount("diana-legend");
  openCard("Diana");
  const button = activateButton("Diana - Scorn of the Moon");
  act(() => button!.click());
  const state = controller.getState();
  expect(state.cards[state.players.p1.legendZone[0]!]!.exhausted).toBe(true);
  expect(state.runePools.p1.restricted).toEqual([
    expect.objectContaining({ only: "showdowns", energy: 1 }),
  ]);
  expect(activateButton("Diana - Scorn of the Moon")).toBeNull();
  expect(container.textContent).toContain("Showdowns only");
});

it("offers Empower on the Legend and on a unit, with the cost, and empowers on click (#617)", () => {
  const controller = mount("akali-empower");
  openCard("Akali - Rogue Assassin");
  const legend = activateButton("Akali - Rogue Assassin");
  expect(legend?.getAttribute("aria-label")).toMatch(/^Activate: Empower \(3 Energy, Rainbow\)/);
  expect(legend?.textContent).toBe("Empower3");
  openCard("Akali - Deadly Weapon");
  expect(activateButton("Akali - Rogue Assassin")).toBeNull();
  const unit = activateButton("Akali - Deadly Weapon");
  expect(unit?.getAttribute("aria-label")).toMatch(/^Activate: Empower \(2 Energy, Fury\)/);
  expect(unit?.textContent).toBe("Empower2");
  act(() => unit!.click());
  // Empower is a Standard ability: it goes on the chain and resolves when both pass Priority.
  expect(controller.getState().chain.items).toHaveLength(1);
  act(() => {
    controller.dispatch({ type: "passPriority", seat: "p1" });
    controller.dispatch({ type: "passPriority", seat: "p2" });
  });
  const state = controller.getState();
  const unitId = state.players.p1.base.find(
    (id) => controller.defs[state.cards[id]!.defId]?.name === "Akali - Deadly Weapon",
  );
  expect(state.cards[unitId!]!.empowered).toBe(true);
  expect(activateButton("Akali - Deadly Weapon")).toBeNull();
  openCard("Akali - Rogue Assassin");
  act(() => activateButton("Akali - Rogue Assassin")?.click());
  act(() => {
    controller.dispatch({ type: "passPriority", seat: "p1" });
    controller.dispatch({ type: "passPriority", seat: "p2" });
  });
  expect(controller.getState().cards[state.players.p1.legendZone[0]!]!.empowered).toBe(true);
});
