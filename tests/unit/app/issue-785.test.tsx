// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { MatchTable } from "@/app/practice/match-table";
import { createPracticeController } from "@/app/practice/practice-params";
import { ConcedeControl, MatchLifecycle } from "@/app/practice/match-lifecycle";
import { OpponentNameProvider } from "@/components/table/opponent-name";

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
function click(text: string) {
  const button = [...container.querySelectorAll("button")].find((b) => b.textContent === text);
  expect(button, text).toBeDefined();
  act(() => button!.click());
}

describe("#785: no residual 'Opponent' against the bot", () => {
  it("names the opponent hand and the turn banner Bot in a bot match", () => {
    const controller = createPracticeController({ kind: "scenario", id: "main-phase", vs: "bot" });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <MatchTable sourceLabel="Test" vs="bot" />
        </MatchProvider>,
      ),
    );
    const hand = container.querySelector('[data-area="opponent-hand"]')!;
    expect(hand.querySelector('[aria-label="Cards in Bot\'s hand"]')).not.toBeNull();
    expect(hand.textContent).not.toContain("Opponent");
    act(() => {
      expect(controller.dispatch({ type: "endTurn", seat: "p1" }).ok).toBe(true);
    });
    const notice = container.querySelector<HTMLElement>('[data-testid="match-notice"]')!;
    expect(notice.textContent).toBe("Bot's turn");
    expect(notice.textContent).not.toContain("Opponent");
  });

  it("says Bot picks in secret and Bot's hand in the setup and mulligan", () => {
    const setup = createPracticeController({ kind: "seed", seed: 3, setup: "interactive" });
    act(() =>
      root.render(
        <MatchProvider controller={setup}>
          <OpponentNameProvider value="Bot">
            <MatchLifecycle botSeat="p2" />
          </OpponentNameProvider>
        </MatchProvider>,
      ),
    );
    const pick = container.querySelector('[data-testid="battlefield-pick"]')!;
    expect(pick.textContent).toContain("Bot picks in secret too. Both are revealed together.");
    expect(pick.textContent).not.toContain("Opponent");

    const mulligan = createPracticeController({ kind: "seed", seed: 1, setup: "auto" });
    act(() =>
      root.render(
        <MatchProvider controller={mulligan}>
          <OpponentNameProvider value="Bot">
            <MatchLifecycle />
          </OpponentNameProvider>
        </MatchProvider>,
      ),
    );
    const backs = container.querySelector(
      '[data-testid="mulligan"] ul[aria-label^="Bot\'s hand:"]',
    );
    expect(backs).not.toBeNull();
    expect(container.querySelector('[data-testid="mulligan"]')!.textContent).not.toContain(
      "Opponent",
    );
  });

  it("asks for concede with Bot wins against the bot", () => {
    const controller = createPracticeController({ kind: "seed", seed: 1, setup: "auto" });
    act(() =>
      root.render(
        <MatchProvider controller={controller}>
          <OpponentNameProvider value="Bot">
            <ConcedeControl />
          </OpponentNameProvider>
        </MatchProvider>,
      ),
    );
    click("Concede");
    const dialog = container.querySelector('[role="dialog"][aria-label="Confirm concede"]')!;
    expect(dialog.textContent).toContain("Concede this game? Bot wins.");
    expect(dialog.textContent).not.toContain("Opponent");
  });
});
