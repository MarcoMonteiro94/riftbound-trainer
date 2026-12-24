// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import {
  DEFAULT_PRACTICE_DECKS,
  createMatchController,
  practiceMatchSetup,
} from "@/lib/sim/client";
import { createPracticeController } from "@/app/practice/practice-params";
import { PracticeSession } from "@/app/practice/practice-session";
import { ConcedeControl, endReason, MatchLifecycle } from "@/app/practice/match-lifecycle";
import { OpponentNameProvider } from "@/components/table/opponent-name";
import { KEEP_CLEAR } from "@/components/table/help/OnboardingTip";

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
  const controller = createPracticeController({ kind: "seed", seed, setup: "auto" });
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
  const original = [...controller.getView("p1").players.p1.hand];
  act(() => cards()[0]!.click());
  act(() => cards()[1]!.click());
  click("Confirm mulligan");
  // p1 locked in; the choice stays hidden until p2 also chooses (#1030).
  expect(controller.getState().turn.phase).toBe("mulligan");
  expect(controller.getState().turn.mulliganPending).toEqual({ p1: false, p2: true });
  expect(controller.getView("p1").players.p1.hand).toEqual(original);
  expect(container.textContent).toContain("Opponent's mulligan");
  click("Keep hand");
  const hand = controller.getView("p1").players.p1.hand;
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
it("#594: both starter titles are kept clear of the coach mark", () => {
  mount();
  click("Keep hand");
  click("Keep hand");
  const labels = [...container.querySelectorAll('[data-testid="starter-label"]')];
  expect(labels.map((label) => label.textContent)).toHaveLength(2);
  for (const label of labels) expect(label.matches(KEEP_CLEAR)).toBe(true);
});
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
  // #1172: only the online result opts into the short-landscape two-column layout.
  expect(result.getAttribute("data-online")).toBeNull();
  expect(result.getAttribute("role")).toBe("dialog");
  expect(result.getAttribute("aria-modal")).toBe("true");
  expect(result.getAttribute("aria-labelledby")).toBe("result-title");
  expect(container.querySelector("#result-title")?.textContent).toBe("Opponent wins");
  expect(result.textContent).toContain("Match complete · Defeat");
  const summary = result.querySelector('[aria-label="Match summary"]')!;
  expect(summary.textContent).toContain("First to8");
  const back = [...result.querySelectorAll("a")].find((a) => a.textContent === "Back to Play");
  expect(back?.getAttribute("href")).toBe("/play");
  const change = result.querySelector('a[href="/play#saved-decks"]');
  expect(change?.textContent).toBe("Change deck");
});

it("#666/#677: New game asks for a new seed; Replay same shuffle keeps the opening hand", () => {
  const onNewGame = vi.fn();
  act(() =>
    root.render(
      <PracticeSession setup={{ kind: "seed", seed: 1, vs: "hotseat" }} onNewGame={onNewGame} />,
    ),
  );
  const original = cards().map((card) => card.dataset.cardId);
  click("Concede");
  click("Concede game");
  click("New game");
  expect(onNewGame).toHaveBeenCalledTimes(1);
  click("Replay same shuffle");
  expect(cards().map((card) => card.dataset.cardId)).toEqual(original);
  expect(onNewGame).toHaveBeenCalledTimes(1);
});

it("#502: the result sits over the final board, folds into a chip and opens again", () => {
  act(() =>
    root.render(
      <PracticeSession setup={{ kind: "seed", seed: 1, vs: "hotseat" }} onNewGame={() => {}} />,
    ),
  );
  click("Concede");
  click("Concede game");
  const field = container.querySelector<HTMLElement>('[data-area="field"]')!;
  expect(field.dataset.frozen).toBe("true");
  expect(field.hasAttribute("inert")).toBe(true);
  expect(field.childElementCount).toBeGreaterThan(0);
  const header = container.querySelector('[data-testid="match-header"]')!;
  expect(header.textContent).not.toContain("Undo");
  expect(header.textContent).not.toContain("Redo");
  const secondary = container.querySelector('[data-testid="result-secondary"]')!;
  expect([...secondary.children].map((child) => child.textContent)).toEqual([
    "Replay same shuffle",
    "Change deck",
    "Back to Play",
  ]);
  act(() => container.querySelector<HTMLButtonElement>('button[aria-label="View board"]')!.click());
  expect(container.querySelector('[data-testid="game-result"]')).toBeNull();
  const chip = container.querySelector<HTMLButtonElement>('[data-testid="game-result-chip"]')!;
  expect(chip.textContent).toContain("Defeat");
  expect(document.activeElement).toBe(chip);
  expect(field.hasAttribute("inert")).toBe(false);
  act(() => chip.click());
  expect(container.querySelector('[data-testid="game-result"]')).not.toBeNull();
  expect(field.hasAttribute("inert")).toBe(true);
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

it("walks the interactive setup: battlefield pick, coin toss, turn order, mulligan (#606)", () => {
  // Seed 3: Player 1 (the human) wins the toss. The bot is not attached here, so
  // Player 2's pick is made by hand through the controller.
  const controller = createPracticeController({ kind: "seed", seed: 3, setup: "interactive" });
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <MatchLifecycle botSeat="p2" />
      </MatchProvider>,
    ),
  );
  expect(container.querySelector('[data-testid="battlefield-pick"]')).not.toBeNull();
  expect(container.querySelectorAll("[data-battlefield-index]")).toHaveLength(3);
  click(container.querySelector("[data-battlefield-index='1']")!.textContent!);
  expect(container.querySelector('[data-testid="setup-waiting"]')).not.toBeNull();
  act(() => {
    controller.dispatch({ type: "chooseBattlefield", seat: "p2", index: 0 });
  });
  expect(container.textContent).toContain("You won the coin toss");
  click("Go second");
  expect(controller.getState().turn.firstPlayer).toBe("p2");
  // Simultaneous mulligan (#1030): p1 still gets its own prompt immediately.
  expect(controller.getState().turn.mulliganPending).toEqual({ p1: true, p2: true });
  expect(controller.getState().turn.phase).toBe("mulligan");
  expect(container.querySelector('[data-testid="mulligan"]')).not.toBeNull();
  expect(container.textContent).toContain("Your mulligan");
});

it.each([
  ["p1", "You choose who goes first", "You lost the last game. Choose who takes the first turn."],
  ["p2", "Opponent chooses who goes first", "Waiting…"],
] as const)(
  "#1488: from game 2 on the loser chooses, with no coin toss (%s chooses)",
  (chooser, title, line) => {
    const { config, defs } = practiceMatchSetup(3, DEFAULT_PRACTICE_DECKS, []);
    const controller = createMatchController({
      config: { ...config, setup: "interactive", turnOrderChooser: chooser },
      defs,
      viewer: "p1",
    });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchLifecycle />
        </MatchProvider>,
      ),
    );
    act(() => {
      controller.dispatch({ type: "chooseBattlefield", seat: "p1", index: 0 });
      controller.dispatch({ type: "chooseBattlefield", seat: "p2", index: 0 });
    });
    expect(container.querySelector("h2")?.textContent).toBe(title);
    expect(container.textContent).toContain(line);
    expect(container.textContent).not.toContain("coin toss");
  },
);

it("#666: the finished board shows no turn indicator nor priority controls; the actions say what they do", () => {
  let newGames = 0;
  act(() =>
    root.render(
      <PracticeSession
        setup={{ kind: "seed", seed: 1, vs: "hotseat" }}
        onNewGame={() => newGames++}
      />,
    ),
  );
  click("Keep hand");
  click("Keep hand");
  click("Start game");
  expect(container.querySelector('[data-testid="chain-action"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="phase-label"]')).not.toBeNull();
  click("Concede");
  click("Concede game");
  const result = container.querySelector<HTMLElement>('[data-testid="game-result"]')!;
  expect(result).not.toBeNull();
  // Neither End Turn nor Pass (not even disabled), nor whose turn it is.
  expect(container.querySelector('[data-testid="chain-action"]')).toBeNull();
  expect(container.querySelector('[data-testid="phase-label"]')).toBeNull();
  const notice = container.querySelector<HTMLElement>('[data-testid="match-notice"]');
  expect(notice?.dataset.kind ?? "result").toBe("result");
  const field = container.querySelector<HTMLElement>('[data-area="field"]')!;
  expect(field.textContent).not.toMatch(/Your turn|Opponent's turn/);
  // One primary action, a new shuffle, and the same-shuffle replay named as such.
  const buttons = [...result.querySelectorAll("button")].map((b) => b.textContent);
  expect(buttons).toContain("New game");
  expect(buttons).toContain("Replay same shuffle");
  expect(buttons).not.toContain("Rematch");
  expect(buttons).not.toContain("Play again");
  const primary = result.querySelector<HTMLButtonElement>("button[data-primary]")!;
  expect(primary.textContent).toBe("New game");
  act(() => primary.click());
  expect(newGames).toBe(1);
});

it("names the other seat Bot on the result and the setup when it is the bot (#775)", () => {
  const controller = createPracticeController({ kind: "seed", seed: 1, setup: "auto" });
  act(() =>
    root.render(
      <MatchProvider controller={controller}>
        <OpponentNameProvider value="Bot">
          <ConcedeControl />
          <MatchLifecycle />
        </OpponentNameProvider>
      </MatchProvider>,
    ),
  );
  expect(container.textContent).not.toContain("Opponent");
  click("Concede");
  click("Concede game");
  expect(container.textContent).toContain("Bot wins");
  expect(container.querySelector('[aria-label="Final score"]')!.textContent).toBe("You0Bot0");
  expect(container.textContent).not.toContain("Opponent");
});
