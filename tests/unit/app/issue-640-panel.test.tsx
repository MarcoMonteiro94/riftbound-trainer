// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import { DecisionHost } from "@/components/table/DecisionHost";
import { PickProvider } from "@/components/table/pick-interaction";

// #640: the rune choice of Annie - Dark Child lists the runes grouped by type with their count
// (one row per type, a − / number / + stepper), so every type shows at once with Confirm.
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

function render(controller: MatchController, withPick = false) {
  const host = <DecisionHost seat="p1" defs={controller.defs} />;
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        {withPick ? <PickProvider seat="p1">{host}</PickProvider> : host}
      </MatchProvider>,
    ),
  );
  return controller;
}
const byLabel = (label: string) =>
  container.querySelector<HTMLElement>(`[aria-label="${label}"]`) ?? undefined;
const confirm = () =>
  [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (el) => el.textContent === "Confirm",
  );
const click = (el: HTMLElement | undefined) => {
  expect(el).toBeDefined();
  act(() => el!.click());
};
const counter = () => container.querySelector('[data-testid="objects-counter"]')?.textContent;

describe.each([false, true])("rune choice grouped by type (pick provider: %s)", (withPick) => {
  it("shows one row per type with its count, no numbered rune names", () => {
    render(createScenarioController("annie-ready-runes-late"), withPick);
    const rows = [...container.querySelectorAll("[data-rune-group]")];
    expect(rows.map((row) => row.querySelector("[data-group-name]")?.textContent).sort()).toEqual([
      "Chaos Rune",
      "Fury Rune",
    ]);
    for (const row of rows) {
      expect(row.querySelector("[data-group-count]")?.textContent).toBe("0 of 3");
    }
    expect(container.textContent).toContain("Annie - Dark Child: ready up to 2 runes");
    expect(container.textContent).not.toMatch(/Rune #\d/);
    expect(confirm()).toBeDefined();
  });

  it("+ chooses a rune of that type, − gives it back, never past up to 2", () => {
    render(createScenarioController("annie-ready-runes-late"), withPick);
    click(byLabel("More: Fury Rune"));
    expect(counter()).toBe("1 of up to 2 chosen");
    expect(byLabel("Fury Rune: 1 of 3 chosen")).toBeDefined();
    click(byLabel("More: Chaos Rune"));
    expect(counter()).toBe("2 of up to 2 chosen");
    // Full: no more of either type.
    expect((byLabel("More: Fury Rune") as HTMLButtonElement).disabled).toBe(true);
    expect((byLabel("More: Chaos Rune") as HTMLButtonElement).disabled).toBe(true);
    click(byLabel("Less: Chaos Rune"));
    expect(counter()).toBe("1 of up to 2 chosen");
  });

  it("Confirm readies the chosen runes of each type", () => {
    const c = render(createScenarioController("annie-ready-runes-late"), withPick);
    const before = c.getState();
    click(byLabel("More: Fury Rune"));
    click(byLabel("More: Fury Rune"));
    click(confirm());
    const intent = c.getLog().at(-1)!.intent as unknown as {
      type: string;
      answer: readonly string[];
    };
    expect(intent.type).toBe("decide");
    expect(intent.answer).toHaveLength(2);
    for (const id of intent.answer) {
      const card = before.cards[id as keyof typeof before.cards]!;
      expect(c.defs[card.defId]!.name).toBe("Fury Rune");
    }
  });
});

describe("other choices keep one row per object", () => {
  it("units still list by name", () => {
    render(createScenarioController("decision-choose-objects"));
    expect(container.querySelector("[data-rune-group]")).toBeNull();
    expect(container.querySelectorAll('[aria-pressed="false"]').length).toBeGreaterThan(0);
  });
});
