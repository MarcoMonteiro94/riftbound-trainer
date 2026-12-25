// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayScreen } from "@/app/play/play-screen";
import { playStarterDecks, playTournamentDecks } from "@/app/play/play-decks";
import { EQUIPPED_DECK_STORAGE_KEY } from "@/app/play/equipped-deck";
import { TOURNAMENT_DECKS } from "@/lib/sim/cards";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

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

const allDecks = () => [...playStarterDecks(), ...playTournamentDecks()];
const render = (decks = allDecks()) => {
  window.localStorage.setItem("riftbound.play.mode", "bot");
  act(() => root.render(<PlayScreen decks={decks} />));
};
const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (element: Element) => act(() => (element as HTMLElement).click());
const press = (label: string, side: string) => {
  const found = [...byTestId(side)!.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  );
  expect(found, label).toBeDefined();
  click(found!);
};
const openBotDecks = () => press("Change bot’s deck", "play-opponent");
const botLink = () =>
  new URL(
    [...container.querySelectorAll<HTMLAnchorElement>("a")].find(
      (a) => a.textContent === "Play vs Bot",
    )!.href,
    "http://x",
  );

describe("/play tournament decks (#1231)", () => {
  it("builds one tournament view per catalog deck with counts and event metadata", () => {
    const views = playTournamentDecks();
    expect(views).toHaveLength(9); // #1524: Vex
    expect(views.map((view) => view.id)).toEqual(TOURNAMENT_DECKS.map((deck) => deck.id));
    for (const [index, view] of views.entries()) {
      const deck = TOURNAMENT_DECKS[index]!;
      expect(view.kind).toBe("tournament");
      expect(view.name).toBe(deck.name);
      expect(view.legendName).toBe(deck.legend);
      expect(view.mainCount).toBe(40);
      expect(view.runeCount).toBe(12);
      expect(view.battlefieldCount).toBe(3);
      expect(view.isLegal).toBe(true);
      expect(view.tournament).toEqual({
        event: deck.event,
        date: deck.date,
        ...(deck.endDate === undefined ? {} : { endDate: deck.endDate }),
        placement: deck.placement,
        players: deck.players,
        sourceUrl: deck.sourceUrl,
      });
    }
  });

  it("lists the nine tournament decks under Tournament with their placing", () => {
    render();
    openBotDecks();
    press("Tournament", "deck-window");
    const tiles = [...byTestId("deck-window")!.querySelectorAll('[data-testid^="deck-tile-"]')];
    expect(tiles.map((tile) => tile.getAttribute("data-testid"))).toEqual(
      TOURNAMENT_DECKS.map((deck) => `deck-tile-${deck.id}`),
    );
    expect(byTestId("deck-tile-kennen-heart-of-the-tempest")!.textContent).toContain(
      "1st, Las Vegas Regional",
    );
    expect(byTestId("deck-tile-diana-scorn-of-the-moon")!.textContent).toContain(
      "2nd, Qingdao Regional",
    );
  });

  it("keeps Garen as the default opponent and carries a chosen tournament deck into the bot match", () => {
    render();
    expect(botLink().searchParams.get("p2")).toBe("garen");
    openBotDecks();
    click(byTestId("deck-tile-azir-emperor-of-the-sands")!);
    expect(byTestId("play-opponent")!.textContent).toContain("Bot with Azir");
    const url = botLink();
    expect(url.searchParams.get("p1")).toBe("annie");
    expect(url.searchParams.get("p2")).toBe("azir-emperor-of-the-sands");
    expect(url.searchParams.get("vs")).toBe("bot");
  });

  it("includes tournament decks in Surprise me", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.999);
    try {
      render();
      openBotDecks();
      click(byTestId("deck-tile-surprise")!);
      const p2 = botLink().searchParams.get("p2")!;
      expect(TOURNAMENT_DECKS.map((deck) => deck.id)).toContain(p2);
    } finally {
      random.mockRestore();
    }
  });

  it("lets the player pick a tournament deck as their own", () => {
    render();
    press("Change deck", "play-you");
    click(byTestId("deck-tile-fiora-grand-duelist")!);
    expect(window.localStorage.getItem(EQUIPPED_DECK_STORAGE_KEY)).toBe("fiora-grand-duelist");
    expect(byTestId("play-you")!.textContent).toContain("8th, Las Vegas Regional");
    const url = botLink();
    expect(url.searchParams.get("p1")).toBe("fiora-grand-duelist");
    expect(url.searchParams.get("p2")).toBe("garen");
  });
});
