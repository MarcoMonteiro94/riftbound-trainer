// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RoomView } from "@/lib/sim/online";
import { OnlineLobby, deckChoiceOf, type OnlineDeckOption } from "@/app/online/online-lobby";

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

const DECKS: readonly OnlineDeckOption[] = [
  {
    kind: "starter",
    id: "annie",
    name: "Annie – Dark Child",
    legend: "Annie - Dark Child",
    isLegal: true,
  },
  {
    kind: "starter",
    id: "garen",
    name: "Garen – Might of Demacia",
    legend: "Garen - Might of Demacia",
    isLegal: true,
  },
  {
    kind: "saved",
    id: "deck-1",
    name: "Saved Garen",
    legend: "Garen - Might of Demacia",
    isLegal: true,
  },
];

const ROOM: RoomView = {
  code: "ROOM2345",
  hostSeat: "p1",
  status: "lobby",
  seed: 7,
  seats: {
    p1: {
      seat: "p1",
      name: "Ana",
      connected: true,
      ready: false,
      deck: {
        name: "Annie – Dark Child",
        legend: "Annie - Dark Child",
        champion: "Annie - Fiery",
      },
    },
    p2: {
      seat: "p2",
      name: "Bia",
      connected: true,
      ready: false,
      deck: {
        name: "Garen – Might of Demacia",
        legend: "Garen - Might of Demacia",
        champion: "Garen - Commander",
      },
    },
  },
  matchId: null,
  rematch: { status: "idle", votes: [] },
  spectatorCount: 0,
  canSpectate: false,
  practice: false,
  mode: "casual",
};

describe("OnlineLobby decks", () => {
  it("shows seed, deck selector and the opponent's public summary", () => {
    const choices: OnlineDeckOption[] = [];
    act(() =>
      root.render(
        <OnlineLobby
          room={ROOM}
          seat="p1"
          connection="connected"
          decks={DECKS}
          selectedDeck="starter:annie"
          onSelectDeck={(option) => choices.push(option)}
          onReady={() => undefined}
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    expect(container.querySelector('[data-testid="online-lobby-source"]')?.textContent).toContain(
      "Room ROOM2345 · Seed 7",
    );
    expect(container.querySelector('[data-testid="selected-deck-name"]')?.textContent).toBe(
      "Annie – Dark Child",
    );
    expect(container.textContent).toContain("Garen - Commander");
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="deck-change"]')!.click());
    expect(container.querySelector('[data-testid="deck-picker"]')).not.toBeNull();
    expect(container.querySelectorAll('[role="radio"]').length).toBe(3);
    act(() =>
      container
        .querySelector<HTMLButtonElement>('[data-testid="deck-option-saved-deck-1"]')!
        .click(),
    );
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="deck-use"]')!.click());
    expect(choices).toHaveLength(1);
    expect(deckChoiceOf(choices[0]!)).toEqual({ kind: "saved", id: "deck-1" });
    expect(container.querySelector('[data-testid="deck-picker"]')).toBeNull();
  });

  it("flags the picker sheet and returns focus to Change on Escape (#1173)", () => {
    act(() =>
      root.render(
        <OnlineLobby
          room={ROOM}
          seat="p1"
          connection="connected"
          decks={DECKS}
          selectedDeck="starter:annie"
          onReady={() => undefined}
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    const lobby = container.querySelector<HTMLElement>('[data-testid="online-lobby"]')!;
    const change = container.querySelector<HTMLButtonElement>('[data-testid="deck-change"]')!;
    expect(lobby.getAttribute("data-picker-open")).toBe("false");
    act(() => change.click());
    expect(lobby.getAttribute("data-picker-open")).toBe("true");
    expect(document.activeElement?.getAttribute("role")).toBe("radio");
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector('[data-testid="deck-picker"]')).toBeNull();
    expect(lobby.getAttribute("data-picker-open")).toBe("false");
    expect(document.activeElement).toBe(change);
  });

  it("blocks Ready and lists the issues when the deck is invalid", () => {
    act(() =>
      root.render(
        <OnlineLobby
          room={ROOM}
          seat="p1"
          connection="connected"
          decks={DECKS}
          selectedDeck="saved:deck-1"
          deckError={{
            message: "The Main Deck has 1 card; the minimum is 40.",
            issues: [{ code: "main-deck-size", message: "The Main Deck has 1 card." }],
          }}
          onReady={() => undefined}
          onLeaveRoom={() => undefined}
        />,
      ),
    );
    const ready = container.querySelector<HTMLButtonElement>('[data-testid="online-ready"]')!;
    expect(ready.disabled).toBe(true);
    const error = container.querySelector('[data-testid="online-deck-error"]');
    expect(error?.textContent).toContain("The Main Deck has 1 card");
    expect(error?.textContent).toContain("minimum is 40");
  });
});
