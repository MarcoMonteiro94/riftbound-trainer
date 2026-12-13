// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { PracticeSession } from "@/app/practice/practice-session";
import { DEFAULT_HOT_SEAT_PREFS } from "@/app/practice/practice-controls";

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

const button = (text: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === text);
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

function mount(vs: "bot" | "hotseat") {
  act(() =>
    root.render(
      <PracticeSession
        setup={{ kind: "seed", seed: 1, vs }}
        onNewGame={() => {}}
        prefs={{ ...DEFAULT_HOT_SEAT_PREFS, skipBotDelay: true }}
        onPrefsChange={() => {}}
      />,
    ),
  );
}

it("against the bot the screen stays on Player 1 and has no hot-seat controls", async () => {
  mount("bot");
  await settle();
  const table = container.querySelector<HTMLElement>('[data-testid="match-table"]')!;
  expect(table.dataset.seat).toBe("p1");
  expect(container.querySelector('[aria-label="Playing as"]')).toBeNull();
  expect(container.textContent).not.toContain("Reveal the opponent");
  expect(container.querySelector('[data-testid="bot-status"]')).not.toBeNull();
  expect(container.textContent).toContain("Skip animation");
});

it("never shows the bot's mulligan hand", async () => {
  mount("bot");
  await settle();
  // The bot (Player 2) mulligans first with seed 1 or answers after the human; either way
  // the only hand on screen with card buttons is the human's.
  const section = container.querySelector<HTMLElement>("section[data-mulligan-seat]");
  if (section) expect(section.dataset.mulliganSeat).toBe("p1");
});

it("hot-seat keeps the seat controls", () => {
  mount("hotseat");
  expect(container.querySelector('[aria-label="Playing as"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="bot-status"]')).toBeNull();
});

it("the bot's actions reach the log under its label", async () => {
  mount("bot");
  for (let i = 0; i < 40; i++) {
    await settle();
    const keep = button("Keep hand");
    const start = button("Start game");
    if (keep) act(() => keep.click());
    else if (start) act(() => start.click());
    else if (container.querySelector('[data-seat="p2"]')) break;
  }
  const botLine = container.querySelector('[data-testid="turn-log"] [data-seat="p2"]');
  expect(botLine?.textContent).toContain("Bot");
});
