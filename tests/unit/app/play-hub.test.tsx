// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayHub } from "@/app/play/play-hub";
import { playStarterDecks, savedPlayDeck } from "@/app/play/play-decks";
import { STARTER_DECKS } from "@/lib/sim/cards";
import { EQUIPPED_DECK_STORAGE_KEY } from "@/app/play/equipped-deck";
import { FIRST_MATCH_DONE_KEY } from "@/app/play/tutorial";
import { SEEN_TIPS_KEY } from "@/lib/sim/client/onboarding-store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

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

function clickByLabel(label: string) {
  const element = [...container.querySelectorAll<HTMLElement>("a, button")].find(
    (candidate) =>
      candidate.getAttribute("aria-label") === label || candidate.textContent === label,
  );
  expect(element, label).toBeDefined();
  act(() => element!.click());
  return element!;
}

function link(name: string) {
  return [...container.querySelectorAll<HTMLAnchorElement>("a")].find(
    (candidate) =>
      candidate.getAttribute("aria-label") === name || candidate.textContent?.includes(name),
  );
}

describe("PlayHub", () => {
  it("presents the modes, real starters and the three-step primer", () => {
    act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} />));
    expect(container.querySelector("h1")?.textContent).toBe("Choose your mode");
    expect(container.textContent).toContain("Play vs Bot");
    expect(container.textContent).toContain("Practice · Hot-seat");
    expect(container.textContent).toContain("Annie – Dark Child");
    expect(container.textContent).toContain("Garen – Might of Demacia");
    expect(container.textContent).toContain("First match with tips");
    expect(container.textContent).toContain("Channel runes");
    expect(container.textContent).toContain("Online 1v1");
    // One "Coming soon" indicator only (the disabled button), not a chip too.
    const occurrences = container.textContent?.split("Coming soon").length ?? 0;
    expect(occurrences - 1).toBe(1);
    const online = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Coming soon"),
    );
    expect(online?.disabled).toBe(true);
  });

  it("links the bot and hot-seat CTAs to the matching practice mode with the equipped deck", () => {
    act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} />));
    const bot = new URL(link("Play vs Bot")!.href, "http://x");
    expect(bot.pathname).toBe("/practice");
    expect(bot.searchParams.get("vs")).toBe("bot");
    expect(bot.searchParams.get("p1")).toBe("annie");
    const hotseat = new URL(link("Start hot-seat practice")!.href, "http://x");
    expect(hotseat.pathname).toBe("/practice");
    expect(hotseat.searchParams.get("vs")).toBe("hotseat");
    expect(hotseat.searchParams.get("p1")).toBe("annie");
  });

  it("offers starter shortcuts that lead to valid practice matches", () => {
    act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} />));
    const annie = new URL(link("Play Annie – Dark Child")!.href, "http://x");
    expect(annie.pathname).toBe("/practice");
    expect(annie.searchParams.get("p1")).toBe("annie");
    expect(annie.searchParams.get("p2")).toBe("garen");
    const garen = new URL(link("Play Garen – Might of Demacia")!.href, "http://x");
    expect(garen.searchParams.get("p1")).toBe("garen");
    expect(garen.searchParams.get("p2")).toBe("annie");
  });

  it("remembers the equipped deck and updates the CTAs", () => {
    act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} />));
    clickByLabel("Equip Garen – Might of Demacia");
    expect(window.localStorage.getItem(EQUIPPED_DECK_STORAGE_KEY)).toBe("garen");
    expect(new URL(link("Play vs Bot")!.href, "http://x").searchParams.get("p1")).toBe("garen");
    expect(container.textContent).toContain("Equipped deck");
  });

  it("restores the equipped deck from storage on mount", () => {
    window.localStorage.setItem(EQUIPPED_DECK_STORAGE_KEY, "garen");
    act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} />));
    expect(new URL(link("Play vs Bot")!.href, "http://x").searchParams.get("p1")).toBe("garen");
  });

  it("offers the tutorial CTA against the Easy bot and clears seen tips on the way in", () => {
    window.localStorage.setItem(SEEN_TIPS_KEY, JSON.stringify(["mulligan", "firstMain"]));
    act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} />));
    const tutorial = new URL(link("Start first match")!.href, "http://x");
    expect(tutorial.pathname).toBe("/practice");
    expect(tutorial.searchParams.get("vs")).toBe("bot");
    expect(tutorial.searchParams.get("level")).toBe("facil");
    expect(tutorial.searchParams.get("p1")).toBe("annie");
    expect(tutorial.searchParams.get("p2")).toBe("garen");
    expect(container.textContent).toContain("First match with tips");
    const cta = link("Start first match")!;
    cta.addEventListener("click", (event) => event.preventDefault());
    act(() => cta.click());
    expect(window.localStorage.getItem(SEEN_TIPS_KEY)).toBeNull();
  });

  it("turns the first-match block into Replay first match after the first completed match", () => {
    window.localStorage.setItem(FIRST_MATCH_DONE_KEY, "1");
    act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} />));
    expect(container.textContent).toContain("Replay the first match");
    expect(link("Replay first match")).toBeDefined();
    expect(link("Start first match")).toBeUndefined();
    const replay = new URL(link("Replay first match")!.href, "http://x");
    expect(replay.searchParams.get("level")).toBe("facil");
    expect(replay.searchParams.get("vs")).toBe("bot");
  });

  it("offers a direct Play link for each saved deck", () => {
    const annie = STARTER_DECKS[0]!;
    const saved = savedPlayDeck({
      id: "deck-1",
      name: "My Annie",
      legend: annie.legend,
      champion: annie.champion,
      list: { ...annie, mainDeck: annie.mainDeck.filter((e) => e.name !== annie.champion) },
      unscriptedCount: 0,
    });
    act(() =>
      root.render(<PlayHub decks={[...playStarterDecks(), saved]} savedDecksUnavailable={false} />),
    );
    const play = new URL(link("Play My Annie")!.href, "http://x");
    expect(play.pathname).toBe("/practice");
    expect(play.searchParams.get("vs")).toBe("bot");
    expect(play.searchParams.get("p1")).toBe("deck-1");
    expect(play.searchParams.get("p2")).toBe("garen");
  });

  it("explains when saved decks are unavailable instead of showing a generic warning", () => {
    act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={true} />));
    expect(container.textContent).toContain(
      "Saved decks are unavailable — the local database isn't connected. Built-in starters still work.",
    );
    expect(container.textContent).toContain("Retry");
    expect(container.textContent).toContain("README");
    expect(container.textContent).not.toContain("Couldn't load all saved decks.");
  });
});
