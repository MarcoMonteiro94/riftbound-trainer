// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SideboardScreen } from "@/app/practice/series/sideboard-screen";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";
import { useLooseSideboard } from "@/lib/sim/client/react/sideboard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const starter: DeckList = STARTER_DECKS[0]!;

function Screen({ list }: { readonly list: DeckList }) {
  const draft = useLooseSideboard(list, list, "1", false);
  if (draft === null) return null;
  return (
    <SideboardScreen
      game={2}
      opponentName="Rival"
      score={{ you: 0, opponent: 1 }}
      opponent="choosing"
      secondsLeft={180}
      draft={draft}
      ready={false}
      sending={false}
      canUnready={false}
      offline={null}
      error={null}
      onReady={() => {}}
      onUnready={() => {}}
    />
  );
}

describe("sideboard screen", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const moves = () => [...host.querySelectorAll<HTMLButtonElement>('[aria-label^="Move 1 "]')];

  it("moves no card when the deck has no sideboard", () => {
    act(() => root.render(<Screen list={starter} />));
    expect(moves().length).toBeGreaterThan(0);
    expect(moves().every((button) => button.disabled)).toBe(true);
    expect(host.textContent).toContain("This deck has no sideboard.");
  });

  it("moves cards when the deck has a sideboard", () => {
    act(() =>
      root.render(<Screen list={{ ...starter, sideboard: [{ name: "Abandon", count: 2 }] }} />),
    );
    expect(moves().every((button) => !button.disabled)).toBe(true);
  });

  const click = (label: string) =>
    act(() => {
      const scope = host.querySelector("dialog") ?? host;
      scope.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
    });

  it("enlarges a champion in the picker without choosing it", () => {
    act(() => root.render(<Screen list={starter} />));
    const chosen = () => host.querySelector("small + b")!.textContent;
    click("Change Chosen Champion");
    click("View Annie - Stubborn");
    expect(host.querySelector('[data-testid="champion-view"]')).not.toBeNull();
    expect(chosen()).toBe("Annie - Fiery");
    click("Back to the champions");
    expect(host.querySelector('[data-testid="champion-view"]')).toBeNull();
    expect(host.querySelector('dialog [aria-label="View Annie - Stubborn"]')).not.toBeNull();
  });
});
