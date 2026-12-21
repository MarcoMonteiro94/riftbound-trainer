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
    expect(container.textContent).toContain("Play online 1v1 first");
    expect(container.textContent).toContain("Play vs Bot");
    expect(container.textContent).toContain("Practice · Hot-seat");
    expect(container.textContent).toContain("Annie – Dark Child");
    expect(container.textContent).toContain("Garen – Might of Demacia");
    expect(container.textContent).toContain("First match with tips");
    expect(container.textContent).toContain("Channel runes");
    expect(container.textContent).toContain("Online 1v1");
    expect(container.textContent).not.toContain("Coming soon");
    expect(container.textContent).not.toContain("Not available yet");
    const online = link("Play online");
    expect(online).toBeDefined();
    expect(online!.getAttribute("href")).toBe("/online");
  });

  it("puts Online 1v1 first with the primary CTA and keeps solo modes and tips after it", () => {
    act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} />));
    const order = [...container.querySelectorAll("[data-testid^='mode-']")].map((el) =>
      el.getAttribute("data-testid"),
    );
    expect(order).toEqual(["mode-online", "mode-bot", "mode-hotseat", "mode-starters"]);
    const online = container.querySelector('[data-testid="mode-online"]')!;
    expect(online.querySelector("[aria-hidden='true']")?.textContent?.trim()).toBe("01");
    const onlineCta = link("Play online")!;
    expect(onlineCta.className).toMatch(/primary/);
    const botCta = [...container.querySelectorAll<HTMLAnchorElement>("a")].find(
      (candidate) => candidate.textContent === "Play vs Bot",
    )!;
    expect(botCta.className).not.toMatch(/primary/);
    const tutorial = container.querySelector('[data-testid="tutorial-block"]')!;
    const guided = container.querySelector('[data-testid="guided-tutorial"]')!;
    expect(
      online.compareDocumentPosition(tutorial) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(online.compareDocumentPosition(guided) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector('[data-testid="mode-online-offline"]')).toBeNull();
  });

  it("explains the offline state on the Online 1v1 card while keeping solo modes available", () => {
    Object.defineProperty(window.navigator, "onLine", { configurable: true, value: false });
    try {
      act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} />));
      const note = container.querySelector('[data-testid="mode-online-offline"]');
      expect(note?.textContent).toContain("online play needs a connection");
      expect(note?.getAttribute("role")).toBe("status");
      expect(link("Play online")?.getAttribute("href")).toBe("/online");
      expect(link("Play vs Bot")).toBeDefined();
      expect(link("Start hot-seat practice")).toBeDefined();
    } finally {
      Object.defineProperty(window.navigator, "onLine", { configurable: true, value: true });
    }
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

  it("links your match history, global stats and the leaderboard from the hub", () => {
    act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} />));
    const nav = container.querySelector('[data-testid="play-record-links"]');
    expect(nav).not.toBeNull();
    expect(link("Your match history")?.getAttribute("href")).toBe("/you");
    expect(link("Global stats")?.getAttribute("href")).toBe("/stats");
    expect(link("Leaderboard")?.getAttribute("href")).toBe("/leaderboard");
  });

  it("hides record links and Ranked copy for non-beta accounts (#1209)", () => {
    act(() =>
      root.render(
        <PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} betaAccess={false} />,
      ),
    );
    expect(container.querySelector('[data-testid="play-record-links"]')).toBeNull();
    expect(link("Your match history")).toBeUndefined();
    expect(link("Global stats")).toBeUndefined();
    expect(link("Leaderboard")).toBeUndefined();
    const online = container.querySelector<HTMLElement>('[data-testid="mode-online"]')!;
    expect(online.textContent).not.toContain("Ranked");
    expect(online.textContent).toContain("Casual matchmaking");
  });

  it("scrolls to the element named by the initial URL hash on mount (#1126)", () => {
    window.history.replaceState(null, "", "/play#saved-decks");
    const scrolled: Element[] = [];
    const scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this);
    });
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      writable: true,
      value: scrollIntoView,
    });
    try {
      act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} />));
      const target = container.querySelector("#saved-decks");
      expect(target).not.toBeNull();
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrolled).toEqual([target]);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    } finally {
      if (descriptor === undefined) {
        delete (Element.prototype as { scrollIntoView?: Element["scrollIntoView"] }).scrollIntoView;
      } else {
        Object.defineProperty(Element.prototype, "scrollIntoView", descriptor);
      }
      window.history.replaceState(null, "", "/");
    }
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
