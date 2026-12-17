// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Battlefield } from "@/components/table/Battlefield";
import { CombatDamagePanel } from "@/components/table/CombatDamagePanel";
import { MatchProvider } from "@/lib/sim/client/react";
import { buildTableView } from "@/lib/sim/client";
import { createScenarioController } from "@/lib/sim/client/scenarios";
import { projectedPreview } from "@/lib/sim/client/fixtures/table-previews";
import { PracticeSession } from "@/app/practice/practice-session";
import { projectState } from "@/lib/sim/engine";

// #683: sobreposições do board em 390x844 e 412x780.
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

function crowdView() {
  const c = createScenarioController("assign-damage-crowd");
  return { c, view: buildTableView(projectState(c.getState(), "p1"), c.defs, "p1") };
}

describe("the assign-damage-crowd scenario", () => {
  it("leaves p1 assigning combat damage among four enemy units", () => {
    const { c } = crowdView();
    const pending = c.getState().pendingDecision;
    expect(pending?.kind).toBe("assignCombatDamage");
    const option = pending?.options[0] as { targets: readonly unknown[] } | undefined;
    expect(option?.targets).toHaveLength(4);
  });
});

describe("the battlefield header", () => {
  it("holds the opponent's Might next to the Showdown chip, before the unit count", () => {
    const { view } = crowdView();
    const bf = view.battlefields.find((b) => b.opponentMight !== null && b.yourMight !== null)!;
    act(() => root.render(<Battlefield battlefield={bf} viewer="p1" />));
    const head = container.querySelector("header")!;
    const items = [...head.children];
    const chip = items.findIndex((el) => /chipShowdown/.test(el.className));
    const might = items.findIndex((el) => el.getAttribute("data-side") === "opponent");
    const count = items.findIndex(
      (el) => el.getAttribute("data-testid") === "battlefield-unit-count",
    );
    expect(chip).toBeGreaterThan(-1);
    expect(might).toBe(chip + 1);
    expect(count).toBe(might + 1);
    // Yours stays on the bottom edge, outside the header.
    const yours = container.querySelector('[data-testid="battlefield-might"][data-side="you"]')!;
    expect(head.contains(yours)).toBe(false);
  });
});

describe("the damage sheet", () => {
  const renderPanel = (id: "assign-damage-crowd" | "assign-damage") => {
    const c = createScenarioController(id);
    act(() =>
      root.render(
        <MatchProvider controller={c}>
          <CombatDamagePanel seat="p1" defs={c.defs} />
        </MatchProvider>,
      ),
    );
    return container.querySelector<HTMLFormElement>('form[aria-label="Assign combat damage"]')!;
  };

  it("compacts its rows from three targets, every target still listed", () => {
    const form = renderPanel("assign-damage-crowd");
    expect(form.dataset.compact).toBe("");
    expect(form.querySelectorAll("li")).toHaveLength(4);
    // The name is its own element, so a long one ellipsizes without pushing the stepper out.
    for (const li of form.querySelectorAll("li")) {
      expect(li.querySelector("[data-target-name]")?.textContent).not.toBe("");
    }
  });

  it("keeps the count and the validator message next to Confirm damage", () => {
    const form = renderPanel("assign-damage-crowd");
    const footer = form.querySelector("[data-damage-footer]")!;
    expect(footer.querySelector('[data-testid="damage-assigned"]')).not.toBeNull();
    expect(footer.querySelector('[data-testid="damage-problem"]')).not.toBeNull();
    expect(footer.querySelector('button[type="submit"]')?.textContent).toBe("Confirm damage");
  });

  it("keeps the roomy rows with fewer targets", () => {
    const form = renderPanel("assign-damage");
    expect(form.dataset.compact).toBeUndefined();
  });
});

describe("five opponent Recruits at a battlefield", () => {
  it("pile under one ×5 counter while Garen and the Sergeant keep their own slots", () => {
    const { state, defs, viewer } = projectedPreview("recruit-swarm");
    const bf = buildTableView(state, defs, viewer).battlefields[1]!;
    act(() => root.render(<Battlefield battlefield={bf} viewer="p1" />));
    const row = container.querySelector<HTMLUListElement>('ul[aria-label^="Opponent\'s units"]')!;
    const slots = [...row.children] as HTMLElement[];
    expect(slots).toHaveLength(7);
    expect(slots.map((li) => li.dataset.stacked ?? "-")).toEqual([
      "-",
      "-",
      "-",
      "",
      "",
      "deep",
      "deep",
    ]);
    const badges = row.querySelectorAll("[data-unit-stack]");
    expect(badges).toHaveLength(1);
    expect(badges[0]!.textContent).toBe("×5");
    expect(badges[0]!.getAttribute("aria-hidden")).toBe("true");
    expect(slots[6]!.contains(badges[0]!)).toBe(true);
    // Every Recruit is still in the list, by name, for a screen reader.
    expect(row.querySelectorAll('[aria-label^="Recruit"]').length).toBe(5);
    // The phone fan spaces the 3 cards outside the pile; the desktop row, which never piles,
    // still counts all 7.
    expect(row.style.getPropertyValue("--fan-count")).toBe("3");
    expect(row.style.getPropertyValue("--hand-count")).toBe("7");
  });
});

describe("the folded game result", () => {
  it("anchors the chip to the empty action row, away from the opponent's hand", () => {
    const slotBox = { top: 516, left: 92, width: 293, height: 50 };
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const box = this.hasAttribute("data-chain-slot")
        ? slotBox
        : { top: 0, left: 0, width: 0, height: 0 };
      return {
        ...box,
        x: box.left,
        y: box.top,
        right: box.left + box.width,
        bottom: box.top + box.height,
        toJSON: () => box,
      } as DOMRect;
    });
    try {
      act(() =>
        root.render(
          <PracticeSession setup={{ kind: "seed", seed: 1, vs: "hotseat" }} onNewGame={() => {}} />,
        ),
      );
      const click = (text: string) =>
        act(() =>
          [...container.querySelectorAll("button")].find((b) => b.textContent === text)!.click(),
        );
      click("Concede");
      click("Concede game");
      act(() =>
        container.querySelector<HTMLButtonElement>('button[aria-label="View board"]')!.click(),
      );
      const chip = container.querySelector<HTMLElement>('[data-testid="game-result-chip"]')!;
      expect(chip.hasAttribute("data-anchored")).toBe(true);
      expect(chip.style.getPropertyValue("--chip-slot-top")).toBe("516px");
      expect(chip.style.getPropertyValue("--chip-slot-width")).toBe("293px");
    } finally {
      rect.mockRestore();
    }
  });
});
