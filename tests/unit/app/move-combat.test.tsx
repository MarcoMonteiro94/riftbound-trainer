// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import { DECK_DEFS } from "@/lib/sim/client/fixtures/decks";
import { PlayTable } from "@/components/table/PlayTable";
import { CombatDamagePanel } from "@/components/table/CombatDamagePanel";
import { OpponentNameProvider } from "@/components/table/opponent-name";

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

function render(controller: MatchController, node: React.ReactNode) {
  act(() => root.render(<MatchProvider controller={controller}>{node}</MatchProvider>));
  return controller;
}
const buttons = (prefix: string) =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].filter(
    (el) => el.getAttribute("aria-label")?.startsWith(prefix) || el.textContent === prefix,
  );
const click = (el: HTMLElement | undefined) => {
  expect(el).toBeDefined();
  act(() => el!.click());
};

describe("moving units", () => {
  it("selecting both units highlights the battlefields and a tap moves the group", () => {
    const c = render(createScenarioController("two-units"), <PlayTable />);
    expect(buttons("Move here:")).toHaveLength(0);
    const units = buttons("Move a-unit-2");
    expect(units).toHaveLength(2);
    click(units[0]);
    click(buttons("Move a-unit-2")[1]);
    expect(buttons("Move a-unit-2").map((b) => b.getAttribute("aria-pressed"))).toEqual([
      "true",
      "true",
    ]);
    expect(container.textContent).toContain("2 units selected");
    const bar = container.querySelector('[data-testid="play-action"]');
    expect(bar?.querySelector('[role="status"]')?.textContent).toContain("2 units selected");
    expect(bar?.querySelector('button[aria-label="Cancel"]')).not.toBeNull();
    expect(buttons("Move here:").map((b) => b.getAttribute("aria-label"))).toEqual([
      "Move here: a-bf-2",
      "Move here: b-bf-3",
    ]);
    // Destinations are chosen on the table (#536): the toast only cancels.
    expect(
      [...container.querySelectorAll("[data-testid='play-action'] button")].map((b) =>
        b.getAttribute("aria-label"),
      ),
    ).toEqual(["Cancel"]);
    click(buttons("Move here: a-bf-2")[0]);
    const bf = c.getState().battlefields.find((b) => b.units.length > 0)!;
    expect(bf.units).toHaveLength(2);
    expect(c.getState().showdown?.battlefield).toBe(bf.card);
  });

  it("a single move selection offers View card, which opens the large preview and returns focus on Esc", () => {
    render(createScenarioController("occupied-battlefield"), <PlayTable />);
    click(buttons("Move a-unit-2")[0]);
    const bar = container.querySelector('[data-testid="play-action"]');
    expect(bar?.querySelector('[role="status"]')?.textContent).toContain("1 unit selected");
    const view = bar?.querySelector<HTMLButtonElement>('button[aria-label="View card"]');
    expect(view).not.toBeNull();
    expect([...bar!.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual([
      "View card",
      "Cancel",
    ]);
    view!.focus();
    click(view!);
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.getAttribute("aria-label")).toBe("a-unit-2, large preview");
    act(() => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(view);
    expect(container.querySelector('[data-testid="play-action"]')).not.toBeNull();
  });

  it("an exhausted unit is not a move button", () => {
    render(createScenarioController("occupied-battlefield"), <PlayTable />);
    expect(buttons("Move a-unit-2")).toHaveLength(1);
    expect(buttons("Move a-unit-2")[0]!.getAttribute("aria-label")).not.toContain("exhausted");
    expect(
      container.querySelectorAll(
        '[role="img"][aria-label^="a-unit-2, unit, cost 2, 2 Might, exhausted"]',
      ),
    ).toHaveLength(1);
  });

  it("the contested battlefield shows the Attacker, the Defender and Focus", () => {
    const c = render(createScenarioController("occupied-battlefield"), <PlayTable />);
    click(buttons("Move a-unit-2")[0]);
    click(buttons("Move here: b-bf-3")[0]);
    expect(c.getState().showdown?.kind).toBe("combat");
    expect(container.querySelector('[data-testid="showdown-detail"]')?.textContent).toBe(
      "Attacker: You · Defender: Opponent · Focus: You",
    );
  });
});

describe("assigning combat damage", () => {
  const problem = () => container.querySelector('[data-testid="damage-problem"]')?.textContent;
  const confirm = () => buttons("Confirm damage")[0]!;

  it("an illegal assignment keeps Confirm disabled with the validator's message", () => {
    const c = render(
      createScenarioController("assign-damage"),
      <CombatDamagePanel seat="p1" defs={DECK_DEFS} />,
    );
    expect(confirm().disabled).toBe(true);
    expect(problem()).toBe("Assign all 2 damage: 0 assigned.");
    click(buttons("More damage to b-unit-1 #1")[0]);
    click(buttons("More damage to b-unit-1 #2")[0]);
    expect(problem()).toBe("Assign lethal damage to one unit before damaging another.");
    expect(confirm().disabled).toBe(true);
    const seq = c.getState().seq;
    click(confirm());
    expect(c.getState().seq).toBe(seq);
  });

  it("a legal assignment resolves the Combat", () => {
    const c = render(
      createScenarioController("assign-damage"),
      <CombatDamagePanel seat="p1" defs={DECK_DEFS} />,
    );
    click(buttons("More damage to b-unit-1 #2")[0]);
    click(buttons("More damage to b-unit-1 #2")[0]);
    expect(problem()).toBe("Ready to confirm.");
    click(confirm());
    expect(c.getState().showdown).toBeNull();
    expect(c.getState().pendingDecision).toBeNull();
    expect(container.textContent).toBe("");
  });

  it("the seat that doesn't decide sees that it is waiting", () => {
    render(
      createScenarioController("assign-damage"),
      <CombatDamagePanel seat="p2" defs={DECK_DEFS} />,
    );
    expect(container.textContent).toBe("Waiting for Opponent to assign combat damage.");
    expect(buttons("Confirm damage")).toHaveLength(0);
  });

  it("names the opponent without an article while assigning combat damage (#1036)", () => {
    render(
      createScenarioController("assign-damage"),
      <OpponentNameProvider value="Ana">
        <CombatDamagePanel seat="p2" defs={DECK_DEFS} />
      </OpponentNameProvider>,
    );
    expect(container.textContent).toBe("Waiting for Ana to assign combat damage.");
  });
});
