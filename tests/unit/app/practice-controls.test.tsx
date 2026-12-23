// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_HOT_SEAT_PREFS, PracticeControls } from "@/app/practice/practice-controls";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

let root: Root | null = null;
let host: HTMLElement;

function render(ui: ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

afterEach(() => {
  act(() => root?.unmount());
  host.remove();
  root = null;
});

beforeEach(() => {
  window.localStorage.clear();
});

function controls(decks: { p1: string; p2: string }, unavailable: boolean) {
  return (
    <PracticeControls
      seat="p1"
      onSeatChange={() => {}}
      prefs={DEFAULT_HOT_SEAT_PREFS}
      onPrefsChange={() => {}}
      seeded={{ seed: 1, decks, savedDecks: [], savedDecksUnavailable: unavailable }}
    />
  );
}

describe("PracticeControls saved-deck availability", () => {
  it("shows no saved-decks warning for built-in starters", () => {
    render(controls({ p1: "annie", p2: "garen" }, true));
    expect(host.textContent).not.toContain("Saved decks are unavailable");
    expect(host.textContent).not.toContain("Couldn't load all saved decks.");
  });

  it("shows the honest unavailable copy with Retry for a saved deck selection", () => {
    render(controls({ p1: "00000000-0000-4000-8000-000000000000", p2: "garen" }, true));
    expect(host.textContent).toContain(
      "Saved decks are unavailable — the local database isn't connected. Built-in starters still work.",
    );
    expect([...host.querySelectorAll("button")].some((b) => b.textContent === "Retry")).toBe(true);
    expect(host.textContent).not.toContain("README");
    expect(host.textContent).not.toContain(".env.example");
  });

  it("does not show the database warning when a local draft is selected", () => {
    render(controls({ p1: "local-abc", p2: "garen" }, true));
    expect(host.textContent).not.toContain("Saved decks are unavailable");
  });
});

describe("PracticeControls deck support warning (#271)", () => {
  it("shows no warning for 100% supported starter decks", () => {
    render(controls({ p1: "annie", p2: "garen" }, false));
    expect(host.querySelectorAll('[data-testid="deck-support-warning"]')).toHaveLength(0);
  });

  it("warns in the deck selector before the match starts for a saved unsupported deck", () => {
    render(
      <PracticeControls
        seat="p1"
        onSeatChange={() => {}}
        prefs={DEFAULT_HOT_SEAT_PREFS}
        onPrefsChange={() => {}}
        onDecksChange={() => {}}
        seeded={{
          seed: 1,
          decks: { p1: "saved-1", p2: "garen" },
          savedDecks: [
            {
              id: "saved-1",
              name: "My Annie",
              list: {
                legend: "annie-dark-child",
                champion: "annie-fiery",
                mainDeck: [],
                runeDeck: [],
                battlefields: [],
              },
              defs: {},
              unscriptedCount: 2,
            },
          ],
          savedDecksUnavailable: false,
        }}
      />,
    );
    const warning = host.querySelector('[data-testid="deck-support-warning"]');
    expect(warning?.textContent).toBe(
      "2 cards have no rules scripts and will play without rules text.",
    );
  });
});
