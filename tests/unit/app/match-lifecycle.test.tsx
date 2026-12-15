// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createPracticeController } from "@/app/practice/practice-params";
import { PracticeSession } from "@/app/practice/practice-session";
import { ConcedeControl, endReason, MatchLifecycle } from "@/app/practice/match-lifecycle";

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
function mount(seed = 1) {
  const controller = createPracticeController({ kind: "seed", seed });
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <ConcedeControl />
        <MatchLifecycle />
      </MatchProvider>,
    ),
  );
  return controller;
}
function click(text: string) {
  const button = [...container.querySelectorAll("button")].find((b) => b.textContent === text);
  expect(button, text).toBeDefined();
  act(() => button!.click());
}
const cards = () => [...container.querySelectorAll<HTMLButtonElement>("button[data-card-id]")];
it("exchanges exactly the two selected cards, preserving the other opening cards", () => {
  const controller = mount();
  const seat = controller.getState().turn.mulliganSeat!;
  const original = [...controller.getView(seat).players[seat].hand];
  act(() => cards()[0]!.click());
  act(() => cards()[1]!.click());
  click("Confirm mulligan");
  const hand = controller.getView(seat).players[seat].hand;
  expect(hand).toHaveLength(original.length);
  expect(hand).toEqual(expect.arrayContaining(original.slice(2)));
  expect(hand).not.toContain(original[0]);
  expect(hand).not.toContain(original[1]);
});
it("prevents selecting a third card and allows changing the selection", () => {
  mount();
  act(() => cards()[0]!.click());
  act(() => cards()[1]!.click());
  expect(cards()[2]!.disabled).toBe(true);
  act(() => cards()[2]!.click());
  expect(container.querySelectorAll('[aria-pressed="true"]')).toHaveLength(2);
  act(() => cards()[0]!.click());
  expect(cards()[2]!.disabled).toBe(false);
  act(() => cards()[2]!.click());
  expect(container.querySelectorAll('[aria-pressed="true"]')).toHaveLength(2);
});
it.each([1, 7])(
  "starts in the First Player's Main Phase after both mulligans (seed %s)",
  (seed) => {
    const controller = mount(seed);
    const first = controller.getState().turn.firstPlayer;
    expect(container.textContent).toContain(`First Player: ${first === "p1" ? "You" : "Opponent"}`);
    click("Keep hand");
    expect(container.querySelectorAll('[aria-pressed="true"]')).toHaveLength(0);
    click("Keep hand");
    expect(controller.getState().turn.phase).toBe("ready");
    click("Start game");
    expect(controller.getState().turn).toMatchObject({
      phase: "main",
      turnPlayer: first,
      number: 1,
    });
  },
);
it("requires confirmation to concede, supports cancel, then names the opponent as winner", () => {
  const controller = mount();
  click("Concede");
  expect(controller.getState().status.kind).toBe("setup");
  expect(document.activeElement?.textContent).toBe("Keep playing");
  click("Keep playing");
  expect(controller.getState().status.kind).toBe("setup");
  expect(document.activeElement?.textContent).toBe("Concede");
  click("Concede");
  click("Concede game");
  expect(controller.getState().status).toEqual({
    kind: "finished",
    winner: "p2",
    reason: "concede",
  });
  expect(window.localStorage.getItem("riftbound.play.firstMatchDone")).toBe("1");
  expect(container.textContent).toContain("Opponent wins");
  expect(document.activeElement?.textContent).toBe("Opponent wins");
  expect(container.textContent).toContain("You conceded.");
  expect(container.textContent).not.toContain("Concede");
  const score = container.querySelector('[aria-label="Final score"]')!;
  expect(score.textContent).toBe("You0Opponent0");
  expect(container.querySelector('[aria-label="Opening hand"]')).toBeNull();
  const result = container.querySelector('[data-testid="game-result"]')!;
  expect(result.getAttribute("data-outcome")).toBe("loss");
  expect(result.textContent).toContain("Match complete · Defeat");
  const summary = result.querySelector('[aria-label="Match summary"]')!;
  expect(summary.textContent).toContain("Victory Score8");
  const back = [...result.querySelectorAll("a")].find((a) => a.textContent === "Back to Play");
  expect(back?.getAttribute("href")).toBe("/play");
  const change = result.querySelector('a[href="/play#saved-decks"]');
  expect(change?.textContent).toBe("Change deck");
});

it("rematch creates a fresh mulligan with the same opening hand", () => {
  act(() =>
    root.render(
      <PracticeSession setup={{ kind: "seed", seed: 1, vs: "hotseat" }} onNewGame={() => {}} />,
    ),
  );
  const original = cards().map((card) => card.dataset.cardId);
  act(() => cards()[0]!.click());
  click("Confirm mulligan");
  click("Keep hand");
  click("Start game");
  click("Concede");
  click("Concede game");
  click("Rematch");
  expect(cards().map((card) => card.dataset.cardId)).toEqual(original);
  expect(container.textContent).toContain("0 of 2 selected");
});

describe("endReason", () => {
  const view = { status: { kind: "finished", winner: "p2", reason: "victory" } } as never;
  const entry = (...events: object[]) => ({ intent: {}, events }) as never;
  const burnOut = (pointTo: string) => ({ kind: "burnOut", seat: "p1", recycled: 0, pointTo });
  const gained = (seat: string) => ({ kind: "pointsGained", seat, amount: 1 });
  const ended = { kind: "gameEnded", winner: "p2", reason: "victory" };

  it("names Burn Out when the winner's last point came from one", () => {
    expect(endReason(view, [entry(burnOut("p2"), gained("p2"), ended)])).toBe("Burn Out");
  });
  it("finds the Burn Out point in an earlier entry when the win came at a later Cleanup", () => {
    expect(endReason(view, [entry(burnOut("p2"), gained("p2")), entry(ended)])).toBe("Burn Out");
  });
  it("ignores a Burn Out that gave the point to the loser", () => {
    expect(endReason(view, [entry(burnOut("p1"), gained("p1"), gained("p2"), ended)])).toBe(
      "Victory Score reached",
    );
  });
  it("defaults to the Victory Score", () => {
    expect(endReason(view, [entry(gained("p2"), ended)])).toBe("Victory Score reached");
    expect(endReason(view, [])).toBe("Victory Score reached");
  });
});
