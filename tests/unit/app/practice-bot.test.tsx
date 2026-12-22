// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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

function mount(
  vs: "bot" | "hotseat",
  level?: "facil" | "normal" | "dificil" | "mestre",
  onLevelChange?: (next: "facil" | "normal" | "dificil" | "mestre") => void,
) {
  act(() =>
    root.render(
      <PracticeSession
        setup={{ kind: "seed", seed: 1, vs, ...(level ? { level } : {}) }}
        onNewGame={() => {}}
        onLevelChange={onLevelChange}
        prefs={{ ...DEFAULT_HOT_SEAT_PREFS, skipBotDelay: true }}
        onPrefsChange={() => {}}
      />,
    ),
  );
  const setup = container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]');
  if (setup && setup.getAttribute("aria-expanded") !== "true") act(() => setup.click());
}

it("against the bot the screen stays on Player 1 and has no hot-seat controls", async () => {
  mount("bot");
  await settle();
  const table = container.querySelector<HTMLElement>('[data-testid="match-table"]')!;
  expect(table.dataset.seat).toBe("p1");
  expect(container.querySelector('[aria-label="Playing as"]')).toBeNull();
  expect(container.textContent).not.toContain("Reveal the opponent");
  const status = container.querySelector<HTMLElement>('[data-testid="bot-status"]')!;
  expect(status).not.toBeNull();
  expect(status.textContent).toContain("Auto resolve");
  expect(
    status.querySelector('[data-testid="auto-resolve-toggle"]')?.closest("label")?.textContent,
  ).toContain("Auto resolve");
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

it("shows the bot's level on the table and lets the player change it", async () => {
  const onLevelChange = vi.fn();
  mount("bot", "dificil", onLevelChange);
  await settle();
  expect(container.querySelector('[data-testid="match-level"]')?.textContent).toContain("Hard");
  const group = container.querySelector<HTMLElement>('[aria-label="Bot difficulty"]')!;
  const buttons = [...group.querySelectorAll("button")];
  expect(buttons.map((b) => b.textContent)).toEqual(["Easy", "Normal", "Hard", "Master"]);
  expect(buttons.find((b) => b.textContent === "Hard")?.getAttribute("aria-pressed")).toBe("true");
  act(() => buttons.find((b) => b.textContent === "Easy")!.click());
  expect(onLevelChange).toHaveBeenCalledWith("facil");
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
  const showEarlier = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "Show earlier turns",
  );
  if (showEarlier) act(() => showEarlier.click());
  const botLine = container.querySelector('[data-testid="turn-log"] [data-seat="p2"]');
  expect(botLine?.textContent).toContain("Bot");
});

it("shows the speed toggle in the bot status and reports changes", async () => {
  const onPrefsChange = vi.fn();
  act(() =>
    root.render(
      <PracticeSession
        setup={{ kind: "seed", seed: 1, vs: "bot" }}
        onNewGame={() => {}}
        prefs={{ ...DEFAULT_HOT_SEAT_PREFS, skipBotDelay: true }}
        onPrefsChange={onPrefsChange}
      />,
    ),
  );
  await settle();
  const status = container.querySelector<HTMLElement>('[data-testid="bot-status"]')!;
  const toggle = status.querySelector<HTMLInputElement>('[data-testid="bot-speed-toggle"]')!;
  expect(toggle.checked).toBe(true);
  expect(toggle.closest("label")?.textContent).toContain("Skip animation");
  act(() => toggle.click());
  expect(onPrefsChange).toHaveBeenCalledWith(expect.objectContaining({ skipBotDelay: false }));
});
