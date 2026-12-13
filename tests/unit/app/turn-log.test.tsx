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
  expect(headings.some((h) => /^Turn 2/.test(h!))).toBe(true);
  const name = [...container.querySelectorAll("button")].find((b) => b.textContent === "a-unit-2");
  expect(name).toBeDefined();
  expect(name!.closest("li")!.textContent).toContain("You played");
});

it("opens Turn 2 after the player ends Turn 1", () => {
  const c = createScenarioController("main-phase");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <TurnLog viewer="p1" bot={null} />
      </MatchProvider>,
    ),
  );
  expect(container.querySelector("h3")?.textContent).toBe("Setup");
  expect(container.textContent).not.toContain("Turn 2");
  act(() => {
    c.dispatch({ type: "endTurn", seat: "p1" });
  });
  expect([...container.querySelectorAll("h3")].at(-1)?.textContent).toBe("Turn 2 · Opponent");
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

it("does not toast the history that was already there", () => {
  const c = createScenarioController("main-three-runes");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <LogToast viewer="p2" bot="p1" logOpen={false} onOpen={() => {}} />
      </MatchProvider>,
    ),
  );
  expect(container.querySelector('[data-testid="log-toast"]')).toBeNull();
});

it("toasts the bot's new line, then hides it after a few seconds", () => {
  vi.useFakeTimers();
  const c = createScenarioController("main-phase");
  act(() =>
    root.render(
      <MatchProvider controller={c}>
        <LogToast viewer="p2" bot="p1" logOpen={false} onOpen={() => {}} />
      </MatchProvider>,
    ),
  );
  expect(container.querySelector('[data-testid="log-toast"]')).toBeNull();
  // The bot ends its turn, producing the next turn heading.
  const intent = c.legalIntents("p1").find((i) => i.type === "endTurn");
  expect(intent).toBeDefined();
  act(() => {
    c.dispatch(intent!);
  });
  const toast = container.querySelector('[data-testid="log-toast"]');
  expect(toast?.textContent).toBe("Bot Ended the turn");
  act(() => {
    vi.advanceTimersByTime(TOAST_MS + 10);
  });
  expect(container.querySelector('[data-testid="log-toast"]')).toBeNull();
});
