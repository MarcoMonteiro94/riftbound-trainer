// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PracticeSession } from "@/app/practice/practice-session";
import type { PracticeOpponent } from "@/app/practice/practice-params";
import type { PracticeDecks } from "@/lib/sim/client";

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
});

interface Spies {
  onNewGame: ReturnType<typeof vi.fn<() => void>>;
  onDecksChange: ReturnType<typeof vi.fn<(decks: PracticeDecks) => void>>;
  onVsChange: ReturnType<typeof vi.fn<(vs: PracticeOpponent) => void>>;
}

function renderSession(): Spies {
  const spies: Spies = {
    onNewGame: vi.fn<() => void>(),
    onDecksChange: vi.fn<(decks: PracticeDecks) => void>(),
    onVsChange: vi.fn<(vs: PracticeOpponent) => void>(),
  };
  act(() =>
    root.render(
      <PracticeSession
        setup={{ kind: "seed", seed: 1, vs: "hotseat" }}
        onNewGame={spies.onNewGame}
        onDecksChange={spies.onDecksChange}
        onVsChange={spies.onVsChange}
      />,
    ),
  );
  openSetup();
  return spies;
}

function openSetup() {
  const setup = container.querySelector<HTMLButtonElement>('[data-testid="setup-toggle"]');
  if (setup && setup.getAttribute("aria-expanded") !== "true") act(() => setup.click());
}

const button = (name: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === name) as
    HTMLButtonElement | undefined;
const confirmBox = () => container.querySelector<HTMLElement>('[data-testid="abandon-confirm"]');
const seq = () => container.querySelector<HTMLElement>('[data-testid="match-table"]')!.dataset.seq;
const deckSelect = (side: "p1" | "p2") =>
  container.querySelector<HTMLSelectElement>(`#practice-deck-${side}`)!;

function chooseDeck(side: "p1" | "p2", value: string) {
  const select = deckSelect(side);
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
  act(() => {
    setter.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function click(el: HTMLElement) {
  act(() => el.click());
}

describe("PracticeSession abandonment guards", () => {
  it("asks before changing a deck mid-match, focuses Keep playing, and cancel preserves the state", () => {
    const spies = renderSession();
    click(button("Keep hand")!);
    const before = seq();
    const originalHand = container.querySelector('[aria-label="Opening hand"]')?.textContent ?? "";
    expect(confirmBox()).toBeNull();

    chooseDeck("p1", "garen");
    expect(confirmBox()?.textContent).toContain("Abandon current match?");
    expect(document.activeElement?.textContent).toBe("Keep playing");
    expect(spies.onDecksChange).not.toHaveBeenCalled();
    expect(seq()).toBe(before);
    expect(deckSelect("p1").value).toBe("annie");
    expect(container.querySelector('[aria-label="Opening hand"]')?.textContent ?? "").toBe(
      originalHand,
    );

    click(button("Keep playing")!);
    expect(confirmBox()).toBeNull();
    expect(spies.onDecksChange).not.toHaveBeenCalled();
    expect(seq()).toBe(before);
    expect(document.contains(document.activeElement)).toBe(true);

    chooseDeck("p1", "garen");
    click(button("Abandon match")!);
    expect(spies.onDecksChange).toHaveBeenCalledWith({
      p1: "garen",
      p2: "garen",
    });
  });

  it("asks before switching the opponent and cancel keeps the current match", () => {
    const spies = renderSession();
    click(button("Bot")!);
    expect(confirmBox()?.textContent).toContain("Abandon current match?");
    expect(spies.onVsChange).not.toHaveBeenCalled();
    click(button("Keep playing")!);
    expect(spies.onVsChange).not.toHaveBeenCalled();
    expect(button("Hot-seat")?.getAttribute("aria-pressed")).toBe("true");

    click(button("Bot")!);
    click(button("Abandon match")!);
    expect(spies.onVsChange).toHaveBeenCalledWith("bot");
  });

  it("asks before Replay same shuffle and New game; cancel leaves seq and hand intact", () => {
    const spies = renderSession();
    click(button("Keep hand")!);
    const before = seq();

    click(button("Replay same shuffle")!);
    expect(confirmBox()?.textContent).toContain("Abandon current match?");
    click(button("Keep playing")!);
    expect(seq()).toBe(before);

    click(button("Replay same shuffle")!);
    click(button("Abandon match")!);
    expect(seq()).toBe("0");
    expect(container.querySelector('[aria-label="Opening hand"]')).not.toBeNull();

    click(button("Keep hand")!);
    const mid = seq();
    openSetup();
    click(button("New game")!);
    expect(confirmBox()).not.toBeNull();
    expect(spies.onNewGame).not.toHaveBeenCalled();
    click(button("Keep playing")!);
    expect(seq()).toBe(mid);
    expect(spies.onNewGame).not.toHaveBeenCalled();

    click(button("New game")!);
    click(button("Abandon match")!);
    expect(spies.onNewGame).toHaveBeenCalledOnce();
  });

  it("guards the Play link and beforeunload while the match is live", () => {
    renderSession();
    const play = [...container.querySelectorAll("a")].find((a) => a.textContent?.includes("Play"))!;
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    act(() => play.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
    expect(confirmBox()?.textContent).toContain("Abandon current match?");
    expect(button("Leave match")).toBeDefined();
    click(button("Keep playing")!);
    expect(confirmBox()).toBeNull();

    const unload = new Event("beforeunload", { cancelable: true });
    act(() => window.dispatchEvent(unload));
    expect(unload.defaultPrevented).toBe(true);
  });
});
