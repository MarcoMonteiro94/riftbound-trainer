// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalDeckList } from "@/app/decks/local-deck-list";
import { writeLocalDeck } from "@/app/decks/local-deck";
import { STARTER_DECKS } from "@/lib/sim/cards";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const annie = STARTER_DECKS[0]!;
const list = {
  legend: annie.legend,
  champion: annie.champion,
  mainDeck: annie.mainDeck.filter((entry) => entry.name !== annie.champion),
  runes: annie.runes,
  battlefields: annie.battlefields,
};

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("LocalDeckList", () => {
  it("offers Play only for legal local drafts, linking to practice with the draft id", async () => {
    writeLocalDeck({ name: "Local Annie", list, isLegal: true });
    writeLocalDeck({ name: "Local Draft", list, isLegal: false });
    await act(async () => root.render(<LocalDeckList />));
    await act(async () => {});
    const plays = [...container.querySelectorAll<HTMLAnchorElement>('a[data-testid="local-play"]')];
    expect(plays).toHaveLength(1);
    expect(plays[0]!.getAttribute("aria-label")).toBe("Play Local Annie");
    expect(plays[0]!.getAttribute("href")).toMatch(/^\/practice\?p1=local-/);
  });
});
