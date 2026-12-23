// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { PickProvider } from "@/components/table/pick-interaction";
import { OnlineDecisionDialog } from "@/app/online/slots/decision-modal";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import { cardInstanceId } from "@/lib/sim/engine";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function renderDialog(controller: MatchController, seat: "p1" | "p2" = "p1") {
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <div data-testid="match-table" tabIndex={-1}>
          <div data-area="field">
            <button type="button">Board target</button>
          </div>
          <div data-area="panel">
            <button type="button">Panel button</button>
          </div>
        </div>
        <PickProvider seat={seat}>
          <OnlineDecisionDialog seat={seat} connection="connected" />
        </PickProvider>
      </MatchProvider>,
    ),
  );
}

const dialog = () => document.querySelector<HTMLElement>('[data-testid="decision"]');
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (element) => element.textContent?.trim() === name,
  );

const KINDS: readonly (readonly [string, Parameters<typeof createScenarioController>[0]])[] = [
  ["yesNo", "decision-yes-no"],
  ["chooseMode", "decision-choose-mode"],
  ["chooseNumber", "decision-choose-number"],
  ["chooseObjects", "decision-choose-objects"],
  ["chooseObjects", "decision-look-top"],
  ["orderItems", "decision-order-items"],
  ["distribute", "decision-distribute"],
  ["chooseName", "decision-choose-name"],
  ["chooseTopOrBottom", "decision-top-or-bottom"],
  ["chooseOption", "decision-choose-option"],
  ["choosePlayer", "decision-choose-player"],
  ["chooseObjects", "assign-damage"],
];

describe("OnlineDecisionDialog (#1031)", () => {
  for (const [kind, scenario] of KINDS) {
    it(`shows ${kind} as a labelled modal dialog for the deciding seat (${scenario})`, () => {
      const controller = createScenarioController(scenario);
      renderDialog(controller);
      const element = dialog();
      expect(element).not.toBeNull();
      expect(element!.getAttribute("role")).toBe("dialog");
      expect(element!.getAttribute("aria-modal")).toBeNull();
      expect(element!.getAttribute("aria-labelledby")).toBeTruthy();
      expect(element!.dataset.modal).toBe("true");
      expect(element!.dataset.onlineDecision).toBe("true");
      const heading = element!.querySelector<HTMLElement>("h2");
      expect(heading?.textContent).toBe("Decision");
      expect(document.activeElement).toBe(heading);
      expect(element!.getAttribute("aria-labelledby")).toBe(heading!.id);
      expect(element!.textContent).not.toContain("No decision pending.");
      expect(element!.textContent).not.toContain("Waiting for");
      expect(element!.dataset.placement).toBe("center");
      const minimize = element!.querySelector<HTMLButtonElement>(
        'header [data-testid="decision-minimize"]',
      );
      expect(minimize).not.toBeNull();
      expect(minimize!.getAttribute("aria-label")).toBe("Minimize decision");
      expect(minimize!.getAttribute("aria-expanded")).toBe("true");
      expect(minimize!.getAttribute("aria-controls")).toBe(element!.id);
    });
  }

  it("(#1418) a Move destination starts folded and opens with its question on a tap", () => {
    renderDialog(createScenarioController("decision-choose-location"));
    expect(dialog()).toBeNull();
    const reopen = document.querySelector<HTMLButtonElement>('[data-testid="decision-reopen"]');
    expect(reopen).not.toBeNull();
    act(() => reopen!.click());
    expect(dialog()!.textContent).toContain("choose where");
  });

  const FOOTER_SCENARIOS: readonly (readonly [
    string,
    Parameters<typeof createScenarioController>[0],
    readonly string[],
  ])[] = [
    ["yesNo", "decision-yes-no", ["Yes", "No"]],
    ["chooseMode", "decision-choose-mode", ["Confirm"]],
    ["chooseNumber", "decision-choose-number", ["Confirm"]],
    ["chooseObjects", "decision-choose-objects", ["Confirm"]],
    ["orderItems", "decision-order-items", ["Confirm order"]],
    ["distribute", "decision-distribute", ["Confirm"]],
    ["chooseName", "decision-choose-name", ["Confirm"]],
    ["assignCombatDamage", "assign-damage", ["Auto-assign", "Confirm damage"]],
  ];

  for (const [kind, scenario, actions] of FOOTER_SCENARIOS) {
    it(`(#1093) keeps ${kind} actions in one footer inside the dialog`, () => {
      renderDialog(createScenarioController(scenario));
      const element = dialog()!;
      const footers = element.querySelectorAll<HTMLElement>('[data-testid="decision-footer"]');
      expect(footers).toHaveLength(1);
      const footer = footers[0]!;
      expect(footer.hasAttribute("data-decision-footer")).toBe(true);
      for (const name of actions) {
        expect(footer.textContent).toContain(name);
      }
    });
  }

  it("keeps the side panel live and makes only the board inert for a non-board decision", () => {
    renderDialog(createScenarioController("decision-yes-no"));
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]')!;
    const field = main.querySelector<HTMLElement>('[data-area="field"]')!;
    const panel = main.querySelector<HTMLElement>('[data-area="panel"]')!;
    expect(main.hasAttribute("inert")).toBe(false);
    expect(main.getAttribute("aria-hidden")).toBeNull();
    expect(field.hasAttribute("inert")).toBe(true);
    expect(field.getAttribute("aria-hidden")).toBe("true");
    expect(panel.hasAttribute("inert")).toBe(false);
    expect(panel.getAttribute("aria-hidden")).toBeNull();
    expect(dialog()!.textContent).toContain("Use this optional effect?");
    act(() => button("Yes")!.click());
    expect(dialog()).toBeNull();
    expect(field.hasAttribute("inert")).toBe(false);
    expect(field.getAttribute("aria-hidden")).toBeNull();
    expect(main.contains(document.activeElement)).toBe(true);
  });

  it("keeps the board field and the side panel live for chooseObjects on the table", () => {
    renderDialog(createScenarioController("decision-choose-objects"));
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]')!;
    const field = main.querySelector<HTMLElement>('[data-area="field"]')!;
    const panel = main.querySelector<HTMLElement>('[data-area="panel"]')!;
    expect(main.hasAttribute("inert")).toBe(false);
    expect(field.hasAttribute("inert")).toBe(false);
    expect(panel.hasAttribute("inert")).toBe(false);
    expect(panel.getAttribute("aria-hidden")).toBeNull();
    const layer = document.querySelector<HTMLElement>('[data-testid="decision-layer"]')!;
    expect(layer.dataset.passthrough).toBe("true");
    expect(layer.dataset.panelLive).toBe("true");
    expect(dialog()!.dataset.passthrough).toBe("true");
    expect(dialog()!.dataset.placement).toBe("center");
  });

  it("blocks the board for looked-at cards (off-board chooseObjects) and keeps the cards in a sized body", () => {
    renderDialog(createScenarioController("decision-look-top"));
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]')!;
    const field = main.querySelector<HTMLElement>('[data-area="field"]')!;
    const panel = main.querySelector<HTMLElement>('[data-area="panel"]')!;
    expect(main.hasAttribute("inert")).toBe(false);
    expect(field.hasAttribute("inert")).toBe(true);
    expect(panel.hasAttribute("inert")).toBe(false);
    expect(dialog()!.dataset.offBoard).toBe("true");
    const layer = document.querySelector<HTMLElement>('[data-testid="decision-layer"]')!;
    expect(layer.dataset.passthrough).toBeUndefined();
  });

  it("shows the replacement order (chooseMode variant) in the modal", () => {
    const controller = createScenarioController("replacement-order");
    const play = controller
      .legalIntents("p1")
      .find(
        (intent) =>
          intent.type === "playCard" &&
          controller.getState().cards[cardInstanceId(intent.cardId)]?.defId === "a-unit-2",
      )!;
    controller.dispatch(play);
    renderDialog(controller);
    expect(dialog()!.textContent).toContain("Choose which replacement effect applies first.");
    expect(dialog()!.dataset.decisionKind).toBe("chooseMode");
  });

  it("is absent for the waiting seat (no blocking overlay for the opponent)", () => {
    renderDialog(createScenarioController("decision-opponent"), "p1");
    expect(dialog()).toBeNull();
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]')!;
    expect(main.hasAttribute("inert")).toBe(false);
  });

  it("shows the decider's decision to the second seat and answers it", () => {
    const controller = createScenarioController("decision-opponent");
    renderDialog(controller, "p2");
    expect(dialog()).not.toBeNull();
    expect(dialog()!.textContent).not.toContain("Waiting for");
    act(() => button("No")!.click());
    expect(controller.getState().pendingDecision).toBeNull();
    expect(dialog()).toBeNull();
  });

  it("minimizes a board-target decision, keeps the field live and reopens it centred", () => {
    renderDialog(createScenarioController("decision-choose-objects"));
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]')!;
    const field = main.querySelector<HTMLElement>('[data-area="field"]')!;
    const panel = main.querySelector<HTMLElement>('[data-area="panel"]')!;
    act(() => button("Minimize")!.click());
    expect(dialog()).toBeNull();
    expect(main.hasAttribute("inert")).toBe(false);
    expect(main.getAttribute("aria-hidden")).toBeNull();
    expect(field.hasAttribute("inert")).toBe(false);
    expect(panel.hasAttribute("inert")).toBe(false);
    const reopen = document.querySelector<HTMLButtonElement>('[data-testid="decision-reopen"]');
    expect(reopen?.textContent).toContain("a-exhaust-two");
    expect(reopen?.textContent).toContain("Exhaust up to 2 units");
    expect(reopen?.textContent).not.toContain("a-exhaust-two: exhaust up to 2 units");
    expect(reopen?.textContent).toContain("No timer");
    expect(reopen?.getAttribute("aria-label")).toMatch(/^Show decision:/);
    expect(reopen?.getAttribute("aria-label")).toContain("a-exhaust-two, Exhaust up to 2 units");
    expect(reopen?.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(reopen);
    act(() => reopen!.click());
    const element = dialog();
    expect(element).not.toBeNull();
    expect(element!.dataset.placement).toBe("center");
    expect(element!.dataset.passthrough).toBe("true");
    expect(panel.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(element!.querySelector("h2"));
  });

  it("minimizes a blocking decision and restores the table", () => {
    renderDialog(createScenarioController("decision-yes-no"));
    const main = document.querySelector<HTMLElement>('[data-testid="match-table"]')!;
    const field = main.querySelector<HTMLElement>('[data-area="field"]')!;
    expect(field.hasAttribute("inert")).toBe(true);
    act(() => button("Minimize")!.click());
    expect(dialog()).toBeNull();
    expect(main.hasAttribute("inert")).toBe(false);
    expect(main.getAttribute("aria-hidden")).toBeNull();
    expect(field.hasAttribute("inert")).toBe(false);
    const reopen = document.querySelector<HTMLButtonElement>('[data-testid="decision-reopen"]');
    expect(reopen).not.toBeNull();
    expect(reopen!.getAttribute("aria-expanded")).toBe("false");
    expect(reopen!.getAttribute("aria-label")).toMatch(/^Show decision:/);
    expect(reopen!.getAttribute("aria-label")).toContain("a-may-draw, Use this optional effect?");
    act(() => reopen!.click());
    expect(dialog()).not.toBeNull();
    expect(dialog()!.dataset.placement).toBe("center");
    expect(field.hasAttribute("inert")).toBe(true);
  });

  it("does not trap Tab inside the dialog while the side panel is live", () => {
    renderDialog(createScenarioController("decision-yes-no"));
    const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});
