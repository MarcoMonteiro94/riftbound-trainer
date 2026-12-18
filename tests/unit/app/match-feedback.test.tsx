// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { MatchTable } from "@/app/practice/match-table";
import { MatchNotice, NOTICE_MS } from "@/app/practice/match-feedback";
import { createPracticeController } from "@/app/practice/practice-params";
import type { MatchNotice as Notice } from "@/lib/sim/client/feedback";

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
  vi.useRealTimers();
});

function renderTable(setup: Parameters<typeof createPracticeController>[0]) {
  const controller = createPracticeController(setup);
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchTable sourceLabel="Test" />
      </MatchProvider>,
    ),
  );
  return controller;
}

const notice = () => container.querySelector<HTMLElement>('[data-testid="match-notice"]');
const region = () => container.querySelector<HTMLElement>('[data-testid="match-notice-region"]');

describe("MatchTable feedback and notices (#269)", () => {
  it("keeps a polite live region in the DOM and stays quiet on arrival", () => {
    renderTable({ kind: "scenario", id: "main-phase" });
    const live = region();
    expect(live).not.toBeNull();
    expect(live!.getAttribute("role")).toBeNull();
    expect(live!.getAttribute("aria-live")).toBe("polite");
    expect(notice()).toBeNull();
  });

  it("shows the turn notice and changes the aria-live text after End Turn", () => {
    vi.useFakeTimers();
    const controller = renderTable({ kind: "scenario", id: "main-phase" });
    expect(region()!.textContent).toBe("");
    act(() => {
      expect(controller.dispatch({ type: "endTurn", seat: "p1" }).ok).toBe(true);
    });
    const shown = notice();
    expect(shown).not.toBeNull();
    expect(shown!.textContent).toBe("Your turn");
    expect(shown!.dataset.kind).toBe("turn");
    expect(region()!.textContent).toBe("Your turn");
    // The persistent header status stays in place beside the transient notice.
    expect(container.querySelector("header")!.textContent).toContain("Turn 1");
    act(() => {
      vi.advanceTimersByTime(NOTICE_MS + 10);
    });
    expect(notice()).toBeNull();
    expect(region()!.textContent).toBe("");
  });

  it("says Opponent's turn when the viewer stays on p1", () => {
    const controller = renderTable({ kind: "scenario", id: "main-phase" });
    // Turn off the hot-seat auto-switch so the screen stays on Player 1.
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]')!.click());
    const controls = container.querySelector<HTMLElement>('[aria-label="Practice"]') ?? container;
    const checkbox = [
      ...controls.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ].find((input) =>
      input.closest("label")?.textContent?.includes("Switch to the player who acts"),
    );
    expect(checkbox).toBeDefined();
    act(() => checkbox!.click());
    act(() => {
      controller.dispatch({ type: "endTurn", seat: "p1" });
    });
    expect(notice()?.textContent).toBe("Opponent's turn");
  });

  it("puts a short feedback layer on the card and battlefield of a play", () => {
    const controller = renderTable({ kind: "scenario", id: "main-three-runes" });
    const state = controller.getState();
    const cardId = state.players.p2.hand.find((id) => state.cards[id]!.defId === "a-unit-2")!;
    const intent = controller
      .legalIntents("p2")
      .find((i) => i.type === "playCard" && i.cardId === cardId && i.location?.kind === "base")!;
    act(() => {
      expect(controller.dispatch(intent).ok).toBe(true);
    });
    const entered = container.querySelectorAll<HTMLElement>('[data-feedback="enter"]');
    expect(entered).toHaveLength(1);
    expect(entered[0]!.querySelector('[data-feedback-layer="enter"]')).not.toBeNull();
    // The state itself is readable without animation: the card is in Your Base.
    expect(entered[0]!.closest('[aria-label="Your Base"]')).not.toBeNull();
  });

  it("marks a moved unit and its battlefield with short feedback", () => {
    const controller = renderTable({ kind: "scenario", id: "two-units" });
    const intent = controller.legalIntents("p1").find((i) => i.type === "standardMove")!;
    act(() => {
      expect(controller.dispatch(intent).ok).toBe(true);
    });
    const moved = container.querySelector<HTMLElement>('[data-feedback="move"]');
    expect(moved).not.toBeNull();
    expect(moved!.querySelector('[data-feedback-layer="move"]')).not.toBeNull();
    const battlefield = container.querySelector<HTMLElement>(
      '[data-area="battlefield"][data-feedback="showdown"]',
    );
    expect(battlefield).not.toBeNull();
    expect(battlefield!.querySelector('[data-feedback-layer="showdown"]')).not.toBeNull();
    expect(notice()?.textContent).toMatch(/^Showdown at /);
  });

  it("announces the result through the live region when the game ends", () => {
    const controller = renderTable({ kind: "scenario", id: "main-phase" });
    act(() => {
      controller.dispatch({ type: "concede", seat: "p1" });
    });
    expect(notice()?.textContent).toBe("Opponent wins");
    expect(notice()?.dataset.kind).toBe("result");
  });
});

describe("MatchNotice", () => {
  it("shows notices in sequence and clears after the last one", () => {
    vi.useFakeTimers();
    const notices: readonly Notice[] = [
      { key: "turn:1", kind: "turn", text: "Your turn" },
      { key: "score:p1", kind: "score", text: "You scored" },
    ];
    act(() =>
      root.render(
        <MatchProvider
          controller={createPracticeController({ kind: "scenario", id: "main-phase" })}
        >
          <MatchNotice notices={notices} />
        </MatchProvider>,
      ),
    );
    expect(notice()?.textContent).toBe("Your turn");
    act(() => {
      vi.advanceTimersByTime(NOTICE_MS + 10);
    });
    expect(notice()?.textContent).toBe("You scored");
    act(() => {
      vi.advanceTimersByTime(NOTICE_MS + 10);
    });
    expect(notice()).toBeNull();
  });
});
