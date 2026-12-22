// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { MatchTable } from "@/app/practice/match-table";
import { createPracticeController } from "@/app/practice/practice-params";
import { cardInstanceId } from "@/lib/sim/engine";

// #961: no desktop, a decisão pendente recebe foco (heading) quando abre e,
// ao ser respondida, devolve o foco para a mesa (ação primária), nunca para o body.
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

function renderTable(setup: Parameters<typeof createPracticeController>[0]) {
  const controller = createPracticeController(setup);
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchTable sourceLabel="Scenario" />
      </MatchProvider>,
    ),
  );
  return controller;
}

describe("desktop decision focus (#961)", () => {
  it("focuses the open decision and returns focus to the table when it resolves", () => {
    const controller = renderTable({ kind: "scenario", id: "replacement-enter-ready" });
    const unit = controller
      .getState()
      .players.p1.hand.find((id) => controller.getState().cards[id]!.defId === "a-unit-2")!;
    const play = controller
      .legalIntents("p1")
      .find(
        (intent) =>
          intent.type === "playCard" &&
          cardInstanceId(intent.cardId) === unit &&
          intent.location?.kind === "base",
      );
    expect(play).toBeDefined();

    act(() => {
      expect(controller.dispatch(play!).ok).toBe(true);
    });

    const sheet = document.querySelector<HTMLElement>('[data-testid="decision"]')!;
    expect(sheet.getAttribute("role")).toBe("dialog");
    expect(sheet.getAttribute("aria-modal")).toBeNull();
    expect(sheet.dataset.modal).toBe("true");
    expect(document.activeElement).toBe(sheet.querySelector("h2"));
    // #1284: desktop keeps the side panel alive while only the board is inert.
    const panel = container.querySelector<HTMLElement>('[data-area="panel"]')!;
    const header = container.querySelector<HTMLElement>('[data-testid="match-header"]')!;
    const field = container.querySelector<HTMLElement>('[data-area="field"]')!;
    expect(panel.hasAttribute("inert")).toBe(false);
    expect(panel.getAttribute("aria-hidden")).toBeNull();
    expect(header.hasAttribute("inert")).toBe(false);
    expect(header.getAttribute("aria-hidden")).toBeNull();
    expect(field.hasAttribute("inert")).toBe(true);

    const yes = [...sheet.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Yes",
    )!;
    act(() => yes.click());
    expect(controller.getState().pendingDecision).toBeNull();

    const table = container.querySelector<HTMLElement>('[data-testid="match-table"]')!;
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).not.toBeNull();
    expect(table.contains(document.activeElement)).toBe(true);
  });
});
