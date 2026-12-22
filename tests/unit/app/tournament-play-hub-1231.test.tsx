// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayHub } from "@/app/play/play-hub";
import { playStarterDecks, playTournamentDecks } from "@/app/play/play-decks";
import { EQUIPPED_DECK_STORAGE_KEY } from "@/app/play/equipped-deck";
import { TOURNAMENT_DECKS } from "@/lib/sim/cards";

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

const allDecks = () => [...playStarterDecks(), ...playTournamentDecks()];
const render = (decks = allDecks()) =>
  act(() => root.render(<PlayHub decks={decks} savedDecksUnavailable={false} />));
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
    expect(views).toHaveLength(8);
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

  it("groups the Opponent deck selector into Starters, Tournament decks and Your decks", () => {
    render();
    const select = container.querySelector<HTMLSelectElement>("#setup-opponent")!;
    expect(
      [...select.querySelectorAll("optgroup")].map((group) => group.getAttribute("label")),
    ).toEqual(["Starters", "Tournament decks", "Your decks"]);
    const tournamentGroup = select.querySelector('optgroup[label="Tournament decks"]')!;
    expect(tournamentGroup.querySelectorAll("option")).toHaveLength(8);
    const kennen = tournamentGroup.querySelector<HTMLOptionElement>(
      'option[value="kennen-heart-of-the-tempest"]',
    )!;
    expect(kennen.textContent).toBe(
      "Kennen – Heart of the Tempest · 1st · Las Vegas Regional Championship 2026",
    );
    const diana = tournamentGroup.querySelector<HTMLOptionElement>(
      'option[value="diana-scorn-of-the-moon"]',
    )!;
    expect(diana.textContent).toBe("Diana – Scorn of the Moon · 2nd · Qingdao Regional Open 2026");
    expect(select.querySelector('optgroup[label="Your decks"]')?.textContent).toContain(
      "No saved decks yet",
    );
  });

  it("keeps Garen as the Default opponent and carries a chosen tournament deck into the bot match", () => {
    render();
    const select = container.querySelector<HTMLSelectElement>("#setup-opponent")!;
    expect(select.options[0]!.textContent).toBe("Default (Garen – Might of Demacia)");
    act(() => {
      select.value = "azir-emperor-of-the-sands";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const detail = container.querySelector('[data-testid="setup-opponent-tournament"]');
    expect(detail?.textContent).toContain("Azir - Emperor of the Sands");
    expect(detail?.textContent).toContain("4th");
    expect(detail?.textContent).toContain("Las Vegas Regional Championship 2026");
    const url = botLink();
    expect(url.searchParams.get("p1")).toBe("annie");
    expect(url.searchParams.get("p2")).toBe("azir-emperor-of-the-sands");
    expect(url.searchParams.get("vs")).toBe("bot");
  });

  it("includes tournament decks in Surprise me", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.999);
    try {
      render();
      const select = container.querySelector<HTMLSelectElement>("#setup-opponent")!;
      act(() => {
        select.value = "surprise";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      const p2 = botLink().searchParams.get("p2")!;
      expect(TOURNAMENT_DECKS.map((deck) => deck.id)).toContain(p2);
      expect(container.textContent).toContain("Today's pick:");
    } finally {
      random.mockRestore();
    }
  });

  it("lets the player equip and play a tournament deck as their own", () => {
    render();
    const row = container.querySelector('[data-testid="deck-fiora-grand-duelist"]')!;
    expect(row.textContent).toContain("Tournament deck");
    expect(row.textContent).toContain("8th");
    expect(row.textContent).toContain("Las Vegas Regional Championship 2026");
    const equip = row.querySelector<HTMLButtonElement>(
      'button[aria-label="Equip Fiora – Grand Duelist"]',
    )!;
    act(() => equip.click());
    expect(window.localStorage.getItem(EQUIPPED_DECK_STORAGE_KEY)).toBe("fiora-grand-duelist");
    const url = botLink();
    expect(url.searchParams.get("p1")).toBe("fiora-grand-duelist");
    expect(url.searchParams.get("p2")).toBe("garen");
    const play = row.querySelector<HTMLAnchorElement>(
      'a[aria-label="Play Fiora – Grand Duelist"]',
    )!;
    const playUrl = new URL(play.href, "http://x");
    expect(playUrl.searchParams.get("p1")).toBe("fiora-grand-duelist");
  });
});
