// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MatchProvider } from "@/lib/sim/client/react";
import { createScenarioController, type MatchController } from "@/lib/sim/client";
import { TurnLog, type LogCardRef } from "@/app/practice/turn-log";
import { LogToast, TOAST_MS } from "@/app/practice/log-toast";
import { HighlightContext } from "@/components/table/highlight";
import { PlayTable } from "@/components/table/PlayTable";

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
  vi.useRealTimers();
});

/** Plays a-unit-2 at the Base of the "main-three-runes" scenario (viewer p2). */
function playUnit(c: MatchController) {
  const state = c.getState();
  const cardId = state.players.p2.hand.find((id) => state.cards[id]!.defId === "a-unit-2")!;
  const intent = c
    .legalIntents("p2")
    .find((i) => i.type === "playCard" && i.cardId === cardId && i.location?.kind === "base")!;
  act(() => {
    c.dispatch(intent);
  });
}

it("groups the lines under a turn heading and names the played card as a button", () => {
  const c = createScenarioController("main-three-runes");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <TurnLog viewer="p2" bot={null} />
      </MatchProvider>,
    ),
  );
  playUnit(c);
  const headings = [...container.querySelectorAll("h3")].map((h) => h.textContent);
  expect(headings.some((h) => /^Turn 1 · You/.test(h!))).toBe(true);
  const name = [...container.querySelectorAll("button")].find((b) => b.textContent === "a-unit-2");
  expect(name).toBeDefined();
  expect(name!.closest("li")!.textContent).toContain("You played");
});

it("opens the opponent's Turn 1 after the player ends Turn 1 (one count per seat, #773)", () => {
  const c = createScenarioController("main-phase");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <TurnLog viewer="p1" bot={null} />
      </MatchProvider>,
    ),
  );
  expect(container.querySelector("h3")?.textContent).toBe("Turn 1 · You");
  expect(container.textContent).not.toContain("Turn 2");
  act(() => {
    c.dispatch({ type: "endTurn", seat: "p1" });
  });
  expect([...container.querySelectorAll("h3")].at(-1)?.textContent).toBe("Turn 1 · Opponent");
});

it("collapses old turns by default and expands them with Show earlier turns", () => {
  const c = createScenarioController("main-phase");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <TurnLog viewer="p1" bot={null} />
      </MatchProvider>,
    ),
  );
  // Scenario main-phase has Setup and Turn 1; only the current turn is open.
  expect([...container.querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Turn 1 · You"]);
  const show = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "Show earlier turns",
  )!;
  expect(show).toBeDefined();
  act(() => show.click());
  expect([...container.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([
    "Setup",
    "Turn 1 · You",
  ]);
  expect(container.textContent).toContain("You kept your opening hand");
  expect(
    [...container.querySelectorAll("button")].some((b) => b.textContent === "Hide earlier turns"),
  ).toBe(true);
  // A new turn auto-collapses the earlier ones again.
  act(() => void c.dispatch({ type: "endTurn", seat: "p1" }));
  expect([...container.querySelectorAll("h3")].map((h) => h.textContent)).toEqual([
    "Turn 1 · Opponent",
  ]);
});

it("Key events hides minor lines and showing them again reveals phases", () => {
  const c = createScenarioController("main-phase");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <TurnLog viewer="p1" bot={null} />
      </MatchProvider>,
    ),
  );
  const keyButton = () =>
    [...container.querySelectorAll("button")].find((b) => b.textContent === "Key events")!;
  expect(keyButton().getAttribute("aria-pressed")).toBe("true");
  expect(container.textContent).not.toContain("Main phase");
  act(() => keyButton().click());
  expect(keyButton().getAttribute("aria-pressed")).toBe("false");
  expect(container.textContent).toContain("Main phase");
  expect(container.textContent).toContain("Cleanup");
  act(() => keyButton().click());
  expect(container.textContent).not.toContain("Main phase");
});

it("marks the current step with aria-current and moves it with new actions", () => {
  const c = createScenarioController("main-three-runes");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <TurnLog viewer="p2" bot={null} />
      </MatchProvider>,
    ),
  );
  playUnit(c);
  const current = () =>
    container.querySelectorAll('[data-testid="turn-log"] [aria-current="step"]');
  expect(current()).toHaveLength(1);
  expect(current()[0]!.textContent).toContain("You played");
  act(() => void c.dispatch({ type: "endTurn", seat: "p2" }));
  expect(current()).toHaveLength(1);
  expect(current()[0]!.textContent).toContain("Opponent drew");
  expect(current()[0]!.closest("li")).toBe(current()[0]);
});

it("copies the log as English text with turn headers and seat labels", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const c = createScenarioController("main-three-runes");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <TurnLog viewer="p2" bot={null} />
      </MatchProvider>,
    ),
  );
  playUnit(c);
  const copy = [...container.querySelectorAll("button")].find((b) => b.textContent === "Copy log")!;
  await act(async () => {
    copy.click();
    await Promise.resolve();
  });
  expect(writeText).toHaveBeenCalledTimes(1);
  const text = writeText.mock.calls[0]![0] as string;
  expect(text).toContain("Turn 1 · You");
  expect(text).toContain("Player 2: You played");
});

it("tapping a name reports the card and tapping again clears it", () => {
  const c = createScenarioController("main-three-runes");
  const seen: (LogCardRef | null)[] = [];
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <TurnLog viewer="p2" bot={null} onHighlight={(card) => seen.push(card)} />
      </MatchProvider>,
    ),
  );
  playUnit(c);
  const name = [...container.querySelectorAll("button")].find((b) => b.textContent === "a-unit-2")!;
  act(() => name.click());
  expect(seen.at(-1)?.name).toBe("a-unit-2");
  expect(name.getAttribute("aria-pressed")).toBe("true");
  act(() => name.click());
  expect(seen.at(-1)).toBeNull();
});

it("highlights the played unit by its Board reference", () => {
  const c = createScenarioController("main-three-runes");
  function TableWithLog() {
    const [selected, setSelected] = useState<LogCardRef | null>(null);
    return (
      <HighlightContext.Provider value={selected ? new Set([selected.ref]) : new Set()}>
        <PlayTable seat="p2" />
        <TurnLog viewer="p2" bot={null} onHighlight={setSelected} />
      </HighlightContext.Provider>
    );
  }
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <TableWithLog />
      </MatchProvider>,
    ),
  );
  playUnit(c);
  const name = [...container.querySelectorAll("button")].find((b) => b.textContent === "a-unit-2")!;
  act(() => name.click());
  const lit = container.querySelectorAll('[data-highlighted="true"]');
  expect(lit).toHaveLength(1);
  expect(lit[0]!.closest('[aria-label="Your Base"]')).not.toBeNull();
});

it("stays where it is when the player scrolled up, and offers a jump to the latest line", () => {
  const sizes = { scrollHeight: 1000, clientHeight: 300 };
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
    () => sizes.scrollHeight,
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
    () => sizes.clientHeight,
  );
  const c = createScenarioController("main-three-runes");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <TurnLog viewer="p2" bot={null} />
      </MatchProvider>,
    ),
  );
  const scroller = container.querySelector<HTMLElement>('[data-testid="turn-log"]');
  expect(scroller).not.toBeNull();
  // At the end: a new line follows it.
  expect(scroller!.scrollTop).toBe(1000);
  // The player scrolls up: new lines no longer move the panel.
  act(() => {
    scroller!.scrollTop = 0;
    scroller!.dispatchEvent(new Event("scroll"));
  });
  playUnit(c);
  expect(scroller!.scrollTop).toBe(0);
  const jump = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "Jump to latest",
  );
  expect(jump).toBeDefined();
  act(() => jump!.click());
  expect(scroller!.scrollTop).toBe(1000);
  expect(
    [...container.querySelectorAll("button")].some((b) => b.textContent === "Jump to latest"),
  ).toBe(false);
  vi.restoreAllMocks();
});

it("renders only the live region, with no toast button", () => {
  const c = createScenarioController("main-three-runes");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <LogToast viewer="p2" bot="p1" logOpen={false} />
      </MatchProvider>,
    ),
  );
  expect(container.querySelector('[data-testid="log-toast"]')).toBeNull();
  expect(container.querySelector("button")).toBeNull();
  const status = container.querySelector('[data-testid="log-toast-status"]');
  expect(status).not.toBeNull();
  expect(status?.getAttribute("aria-live")).toBe("polite");
  expect(status?.getAttribute("aria-atomic")).toBe("true");
  expect(status?.textContent).toBe("");
});

it("keeps the history that was already there quiet", () => {
  const c = createScenarioController("main-three-runes");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <LogToast viewer="p2" bot="p1" logOpen={false} />
      </MatchProvider>,
    ),
  );
  expect(container.querySelector('[data-testid="log-toast-status"]')?.textContent).toBe("");
});

it("announces the bot's new line, then clears it after a few seconds", () => {
  vi.useFakeTimers();
  const c = createScenarioController("main-phase");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <LogToast viewer="p2" bot="p1" logOpen={false} />
      </MatchProvider>,
    ),
  );
  const status = container.querySelector('[data-testid="log-toast-status"]');
  expect(status?.textContent).toBe("");
  expect(container.querySelector("button")).toBeNull();
  // The bot ends its turn, producing the next turn heading.
  const intent = c.legalIntents("p1").find((i) => i.type === "endTurn");
  expect(intent).toBeDefined();
  act(() => {
    c.dispatch(intent!);
  });
  expect(container.querySelector('[data-testid="log-toast"]')).toBeNull();
  expect(container.querySelector("button")).toBeNull();
  expect(status?.textContent).toBe("Bot Ended the turn");
  act(() => {
    vi.advanceTimersByTime(TOAST_MS + 10);
  });
  expect(status?.textContent).toBe("");
});

it("keeps the live region mounted before the bot acts and fills it with the line (#1343)", () => {
  const c = createScenarioController("main-phase");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <LogToast viewer="p2" bot="p1" logOpen={false} />
      </MatchProvider>,
    ),
  );
  const status = container.querySelector('[data-testid="log-toast-status"]');
  expect(status).not.toBeNull();
  expect(status?.getAttribute("aria-live")).toBe("polite");
  expect(status?.getAttribute("aria-atomic")).toBe("true");
  expect(status?.textContent).toBe("");
  const intent = c.legalIntents("p1").find((i) => i.type === "endTurn");
  act(() => {
    c.dispatch(intent!);
  });
  expect(container.querySelector('[data-testid="log-toast"]')).toBeNull();
  expect(status?.textContent).toBe("Bot Ended the turn");
});

// #684: the result popover already says who won: no bot announcement over it.
it("does not announce the bot's line once the game is over", () => {
  const c = createScenarioController("main-phase");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <LogToast viewer="p2" bot="p1" logOpen={false} />
      </MatchProvider>,
    ),
  );
  // The bot acts and its line is announced; the game then ends while it is up.
  const intent = c.legalIntents("p1").find((i) => i.type === "endTurn");
  act(() => {
    c.dispatch(intent!);
  });
  const status = container.querySelector('[data-testid="log-toast-status"]');
  expect(status?.textContent).toBe("Bot Ended the turn");
  act(() => {
    c.dispatch({ type: "concede", seat: "p2" });
  });
  expect(c.getState().status.kind).toBe("finished");
  expect(status?.textContent).toBe("");
});
