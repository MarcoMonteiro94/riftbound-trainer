// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayScreen } from "@/app/play/play-screen";
import { PlaySkeleton } from "@/app/play/play-skeleton";
import { playStarterDecks, playTournamentDecks, savedPlayDeck } from "@/app/play/play-decks";
import { FIRST_MATCH_DONE_KEY } from "@/app/play/tutorial";
import { takeRequeueRequest, takeRoomRequest } from "@/app/online/online-session";
import { STARTER_DECKS } from "@/lib/sim/cards";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const starters = playStarterDecks();
const tournament = playTournamentDecks();
const catalog = [...starters, ...tournament];

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/play");
  // A returning player: the first-visit notice has its own tests.
  window.localStorage.setItem(FIRST_MATCH_DONE_KEY, "1");
  push.mockReset();
  refresh.mockReset();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Props = Parameters<typeof PlayScreen>[0];

function render(props: Partial<Props> = {}) {
  act(() => root.render(<PlayScreen decks={catalog} betaAccess {...props} />));
}

/** A new visit: what `localStorage` kept is all that survives. */
function revisit(props: Partial<Props> = {}) {
  act(() => root.unmount());
  root = createRoot(container);
  render(props);
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');

function button(name: string, scope: ParentNode = document): HTMLElement {
  const found = [...scope.querySelectorAll<HTMLElement>("a, button")].find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent?.trim()) === name,
  );
  expect(found, name).toBeDefined();
  return found!;
}

const click = (el: Element) => act(() => (el as HTMLElement).click());
const tab = (name: string) =>
  click(button(name, document.querySelector('[aria-label="Play against"]')!));
const group = (label: string, scope: ParentNode) =>
  scope.querySelector<HTMLElement>(`[role="group"][aria-label="${label}"]`)!;
const pressed = (scope: ParentNode) =>
  scope.querySelector('[aria-pressed="true"]')?.textContent?.trim();
const goHref = () => byTestId("play-go")!.getAttribute("href");

describe("loading", () => {
  it("keeps the title and the main button where the table will have them", () => {
    const html = renderToStaticMarkup(<PlaySkeleton />);
    expect(html).toContain("<h1>Play</h1>");
    expect(html).toContain('data-testid="play-skeleton-go"');
  });
});

describe("the table", () => {
  it("opens on Online with your deck, the four modes and one gold button", () => {
    render();
    const tabs = document.querySelector('[aria-label="Play against"]')!;
    expect([...tabs.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "Online",
      "Friend",
      "Bot",
      "Same device",
    ]);
    expect(pressed(tabs)).toBe("Online");
    expect(document.querySelector('[aria-label="Match setup"]')).not.toBeNull();

    const you = byTestId("play-you")!;
    expect(you.querySelector("h2")?.textContent).toBe("Annie, Dark Child");
    expect(you.textContent).toContain("Starter deck");
    button("Change deck", you);

    expect(byTestId("play-opponent")!.querySelector("h2")?.textContent).toBe("Another player");
    expect(byTestId("play-go")!.textContent).toBe("Find Casual match");
    expect(document.querySelectorAll(".btn-primary")).toHaveLength(1);
  });

  it("links to the tutorial, the history and the leaderboard", () => {
    render();
    const links = byTestId("play-record-links")!;
    expect(button("Tutorial", links).getAttribute("href")).toBe("/tutorial");
    button("History", links);
    expect(button("Leaderboard", links).getAttribute("href")).toBe("/leaderboard");
  });

  const leaderboard = (me: object | null) =>
    vi.fn(async (input: unknown) =>
      String(input).startsWith("/api/leaderboard")
        ? Response.json({ me })
        : new Response(null, { status: 204 }),
    );

  it("shows your Ranked points and the next tier, read from the app itself", async () => {
    const fetch = leaderboard({ rating: 1688, games: 20 });
    vi.stubGlobal("fetch", fetch);
    render();
    await act(async () => {});
    expect(byTestId("play-type-ranked")!.textContent).toContain("Gold, 1,688");
    click(byTestId("play-type-ranked")!);
    expect(byTestId("play-opponent")!.textContent).toContain("Gold, 12 to Platinum");
    expect(fetch.mock.calls.map(([url]) => String(url))).toContain("/api/leaderboard?limit=1");
  });

  it("starts an unranked player at the base rating", async () => {
    vi.stubGlobal("fetch", leaderboard(null));
    render();
    await act(async () => {});
    expect(byTestId("play-type-ranked")!.textContent).toContain("Silver, 1,500");
  });

  it("asks for no rating on an account without Ranked", async () => {
    const fetch = leaderboard(null);
    vi.stubGlobal("fetch", fetch);
    render({ betaAccess: false });
    await act(async () => {});
    expect(fetch.mock.calls.map(([url]) => String(url))).not.toContain("/api/leaderboard?limit=1");
  });

  it("switches between Casual and Ranked", () => {
    render();
    click(byTestId("play-type-ranked")!);
    expect(byTestId("play-go")!.textContent).toBe("Find Ranked match");
    expect(byTestId("play-type-ranked")!.getAttribute("aria-pressed")).toBe("true");
    revisit();
    expect(byTestId("play-go")!.textContent).toBe("Find Ranked match");
  });
});

describe("decks", () => {
  it("reads the catalog decks as name, epithet, and leaves your deck names alone", () => {
    const list = { legend: "", champion: "", mainDeck: [], runes: [], battlefields: [] };
    const mine = savedPlayDeck({
      id: "mine",
      name: "Burn – test",
      legend: STARTER_DECKS[0]!.legend,
      champion: STARTER_DECKS[0]!.champion,
      list,
      unscriptedCount: 0,
      isLegal: false,
    });
    render({ decks: [...catalog, mine] });
    click(button("Change deck", byTestId("play-you")!));
    expect(byTestId("deck-tile-annie")!.textContent).toContain("Annie, Dark Child");
    expect(byTestId(`deck-tile-${tournament[0]!.id}`)!.textContent).toContain(
      "Kennen, Heart of the Tempest",
    );
    expect(byTestId("deck-tile-mine")!.textContent).toContain("Burn – test");
  });

  it("switches your deck in the window and brings it back next visit", () => {
    render();
    const trigger = button("Change deck", byTestId("play-you")!);
    act(() => trigger.focus());
    click(trigger);
    expect(dialog()!.querySelector("h2")?.textContent).toBe("Choose your deck");
    expect(dialog()!.contains(document.activeElement)).toBe(true);
    expect(byTestId("deck-tile-annie")!.getAttribute("aria-pressed")).toBe("true");

    click(byTestId(`deck-tile-${tournament[1]!.id}`)!);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(byTestId("play-you")!.querySelector("h2")?.textContent).toBe("Sett, The Boss");
    expect(byTestId("play-you")!.textContent).toContain("2nd, Las Vegas Regional");

    revisit();
    expect(byTestId("play-you")!.querySelector("h2")?.textContent).toBe("Sett, The Boss");
  });

  it("searches and filters the deck window, with a way out of an empty result", () => {
    render();
    click(button("Change deck", byTestId("play-you")!));
    click(button("Starter", group("Deck type", dialog()!)));
    expect(dialog()!.querySelectorAll('[data-testid^="deck-tile-"]')).toHaveLength(2);

    const search = dialog()!.querySelector<HTMLInputElement>('input[type="search"]')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setValue.call(search, "zzz");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(dialog()!.textContent).toContain("No deck found");
    expect(dialog()!.textContent).toContain("Nothing matches “zzz”.");
    click(button("Clear search", dialog()!));
    expect(dialog()!.querySelectorAll('[data-testid^="deck-tile-"]')).toHaveLength(2);

    click(button("Yours", group("Deck type", dialog()!)));
    expect(dialog()!.textContent).toContain("You haven’t saved a deck yet.");
    expect(button("New deck", dialog()!).getAttribute("href")).toBe("/decks/new");
  });

  it("lists the starters first, then your decks, then the tournament ones", () => {
    const list = { legend: "", champion: "", mainDeck: [], runes: [], battlefields: [] };
    const mine = savedPlayDeck({
      id: "mine",
      name: "Jinx burn v3",
      legend: STARTER_DECKS[0]!.legend,
      champion: STARTER_DECKS[0]!.champion,
      list,
      unscriptedCount: 0,
      isLegal: false,
    });
    // The page hands over the saved decks after the catalog ones.
    render({ decks: [...catalog, mine] });
    click(button("Change deck", byTestId("play-you")!));
    const ids = [...dialog()!.querySelectorAll('[data-testid^="deck-tile-"]')].map((tile) =>
      tile.getAttribute("data-testid")!.replace("deck-tile-", ""),
    );
    expect(ids).toEqual([...starters.map((d) => d.id), "mine", ...tournament.map((d) => d.id)]);
  });

  it("closes the window with Escape and with a tap outside", () => {
    render();
    const trigger = button("Change deck", byTestId("play-you")!);
    click(trigger);
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(dialog()).toBeNull();

    click(trigger);
    click(dialog()!.parentElement!);
    expect(dialog()).toBeNull();
  });

  it("opens the window from the old #saved-decks link", () => {
    window.history.replaceState(null, "", "/play#saved-decks");
    render();
    expect(dialog()!.querySelector("h2")?.textContent).toBe("Choose your deck");
    click(button("Close", dialog()!));
    expect(window.location.hash).toBe("");
  });
});

describe("Bot", () => {
  const opponent = () => byTestId("play-opponent")!;

  it("configures the level, who goes first and the deck, then starts", () => {
    render();
    tab("Bot");
    expect(opponent().querySelector("h2")?.textContent).toContain("Bot with Garen");
    expect(byTestId("play-go")!.textContent).toBe("Play vs Bot");
    expect(goHref()).toBe("/practice?p1=annie&p2=garen&vs=bot&level=normal");

    click(button("Master", group("Bot level", opponent())));
    click(button("Bot", group("Who goes first", opponent())));
    expect(goHref()).toBe("/practice?p1=annie&p2=garen&vs=bot&first=p2&level=mestre");

    click(button("Change bot’s deck", opponent()));
    expect(dialog()!.querySelector("h2")?.textContent).toBe("Bot’s deck");
    click(byTestId(`deck-tile-${tournament[0]!.id}`)!);
    expect(goHref()).toContain(`p2=${tournament[0]!.id}`);

    revisit();
    expect(byTestId("play-hub")!.getAttribute("data-mode")).toBe("bot");
    expect(goHref()).toContain(`p2=${tournament[0]!.id}&vs=bot&level=mestre`);
  });

  it("rolls a deck for Surprise me without naming it", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.999);
    render();
    tab("Bot");
    click(button("Change bot’s deck", opponent()));
    click(byTestId("deck-tile-surprise")!);
    expect(opponent().querySelector("h2")?.textContent).toBe("Bot with a surprise deck");
    expect(goHref()).toContain(`p2=${tournament.at(-1)!.id}`);
  });

  it("keeps the options behind a button for the phone", () => {
    render();
    tab("Bot");
    click(button("Options", opponent()));
    expect(dialog()!.querySelector("h2")?.textContent).toBe("Bot options");
    click(button("Hard", group("Bot level", dialog()!)));
    expect(goHref()).toContain("level=dificil");
    expect(pressed(group("Bot level", opponent()))).toBe("Hard");
  });
});

describe("Same device", () => {
  it("starts a hot-seat game with both decks and who goes first", () => {
    render();
    tab("Same device");
    const opponent = byTestId("play-opponent")!;
    expect(opponent.querySelector("h2")?.textContent).toContain("Player 2 with Garen");
    expect(byTestId("play-go")!.textContent).toBe("Start game");
    expect(goHref()).toBe("/practice?p1=annie&p2=garen&vs=hotseat");
    click(button("Player 2", group("Who goes first", opponent)));
    expect(goHref()).toBe("/practice?p1=annie&p2=garen&vs=hotseat&first=p2");
    click(button("Change deck", opponent));
    expect(dialog()!.querySelector("h2")?.textContent).toBe("Player 2’s deck");
  });
});

describe("saved decks", () => {
  const starter = STARTER_DECKS[0]!;
  const list = {
    legend: starter.legend,
    champion: starter.champion,
    mainDeck: [{ name: "Traveling Merchant", count: 3 }],
    runes: [],
    battlefields: [],
  };
  const short = savedPlayDeck({
    id: "short",
    name: "Mushroom season",
    legend: starter.legend,
    champion: starter.champion,
    list,
    unscriptedCount: 0,
    isLegal: false,
  });

  it("says what an incomplete deck misses and links to the editor", () => {
    window.localStorage.setItem("riftbound.play.equippedDeck", "short");
    render({ decks: [...catalog, short] });
    const you = byTestId("play-you")!;
    expect(you.textContent).toContain("4 of 40 cards.");
    expect(button("Add 36", you).getAttribute("href")).toBe("/decks/short");
    expect(byTestId("play-go")!.hasAttribute("disabled")).toBe(true);
    expect(byTestId("play-why")!.textContent).toContain("Your deck has 4 of 40 cards.");
    expect(button("Add 36 to play").getAttribute("href")).toBe("/decks/short");
  });

  it("lists the cards without an effect on tapping See which", () => {
    const deck = {
      ...short,
      id: "odd",
      isLegal: true,
      mainCount: 40,
      unscriptedCount: 3,
      unscriptedCards: [{ name: "Traveling Merchant", count: 3 }],
    };
    window.localStorage.setItem("riftbound.play.equippedDeck", "odd");
    render({ decks: [...catalog, deck] });
    const you = byTestId("play-you")!;
    expect(you.textContent).toContain("3 cards have no effect in the game yet.");
    expect(byTestId("play-go")!.hasAttribute("disabled")).toBe(false);
    click(button("See which", you));
    expect(dialog()!.textContent).toContain("Traveling Merchant");
    expect(dialog()!.textContent).toContain("×3");
  });
});

const notice = () => byTestId("guided-tutorial");
const setOnline = (value: boolean) =>
  vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(value);
const settle = () => act(async () => {});

describe("first visit", () => {
  beforeEach(() => window.localStorage.clear());

  it("gives the gold to the tutorial and leaves Play neutral", () => {
    render();
    expect(notice()!.textContent).toContain("First time playing Riftbound?");
    const start = button("Start tutorial", notice()!);
    expect(start.getAttribute("href")).toBe("/tutorial");
    expect([...document.querySelectorAll(".btn-primary")]).toEqual([start]);
    expect(byTestId("play-go")!.className).toContain("btn-secondary");
    expect(byTestId("play-record-links")!.textContent).not.toContain("Tutorial");
  });

  it("stays dismissed after Not now, and Tutorial moves to the links", () => {
    render();
    click(button("Not now", notice()!));
    expect(notice()).toBeNull();
    expect(byTestId("play-go")!.className).toContain("btn-primary");
    button("Tutorial", byTestId("play-record-links")!);
    revisit();
    expect(notice()).toBeNull();
  });

  it("offers to resume a tutorial that was left half way", () => {
    window.localStorage.setItem("riftbound.tutorial.progress", "{}");
    render();
    expect(notice()).toBeNull();
    button("Resume tutorial", byTestId("play-record-links")!);
  });
});

describe("account without the beta", () => {
  it("has no Ranked and no Leaderboard", () => {
    window.localStorage.setItem("riftbound.play.mode", "ranked");
    render({ betaAccess: false });
    expect(byTestId("play-go")!.textContent).toBe("Find Casual match");
    expect(document.body.textContent).not.toContain("Ranked");
    expect(byTestId("play-record-links")!.textContent).not.toContain("Leaderboard");
    expect(byTestId("play-opponent")!.textContent).toContain("No points at stake.");
  });
});

describe("offline", () => {
  it("says so, stops the online modes and keeps Bot and Same device", () => {
    setOnline(false);
    render();
    const banner = byTestId("offline-banner")!;
    expect(banner.getAttribute("role")).toBe("status");
    expect(banner.textContent).toBe("You’re offline. Bot and Same device still work.");
    expect(banner.querySelector("svg.lucide-wifi-off")).not.toBeNull();
    expect(byTestId("play-go")!.hasAttribute("disabled")).toBe(true);
    expect(byTestId("play-opponent")!.textContent).toContain("Needs a connection");
    tab("Friend");
    expect(byTestId("play-go")!.hasAttribute("disabled")).toBe(true);
    tab("Bot");
    expect(goHref()).toContain("vs=bot");
    tab("Same device");
    expect(goHref()).toContain("vs=hotseat");
  });
});

describe("saved decks that failed to load", () => {
  it("says so in the deck window and tries again", () => {
    render({ savedDecksUnavailable: true });
    click(button("Change deck", byTestId("play-you")!));
    const failed = byTestId("play-decks-unavailable")!;
    expect(failed.textContent).toContain("Couldn’t load your saved decks.");
    click(button("Try again", failed));
    expect(refresh).toHaveBeenCalledOnce();
    // Built-in decks still work.
    expect(byTestId("deck-tile-annie")).not.toBeNull();
  });
});

describe("history", () => {
  it("opens the local match history in a window", () => {
    render();
    click(button("History", byTestId("play-record-links")!));
    expect(dialog()!.querySelector("h2")?.textContent).toBe("Match history");
    expect(dialog()!.textContent).toContain("No matches yet.");
  });
});

describe("going online", () => {
  it("takes the deck and the queue to /online", () => {
    render();
    click(byTestId("play-type-ranked")!);
    click(byTestId("play-go")!);
    expect(takeRequeueRequest()).toEqual({ mode: "ranked", deckKey: "starter:annie" });
    expect(push).toHaveBeenCalledWith("/online?notice=find-match");
  });

  it("creates a room with the deck and the undo choice", () => {
    render();
    tab("Friend");
    const undo = byTestId("play-opponent")!.querySelector<HTMLInputElement>('[type="checkbox"]')!;
    expect(undo.checked).toBe(true);
    click(undo);
    expect(byTestId("play-go")!.textContent).toBe("Create a room");
    click(byTestId("play-go")!);
    expect(takeRoomRequest()).toEqual({ deckKey: "starter:annie", undo: false });
    expect(push).toHaveBeenCalledWith("/online?notice=create-room");
  });

  it("joins or watches a room once the code has 8 characters", () => {
    render();
    tab("Friend");
    const opponent = byTestId("play-opponent")!;
    const input = opponent.querySelector<HTMLInputElement>('input[placeholder="ABCD2345"]')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const type = (value: string) =>
      act(() => {
        setValue.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    type("k7qx-2m");
    expect(input.value).toBe("K7QX2M");
    expect(button("Join", opponent).hasAttribute("disabled")).toBe(true);
    type("k7qx2m9r");
    click(button("Join", opponent));
    expect(push).toHaveBeenLastCalledWith("/online/room/K7QX2M9R");
    click(button("Watch", opponent));
    expect(push).toHaveBeenLastCalledWith("/online/watch/K7QX2M9R");
  });

  it("takes the room code in its own window on the phone", () => {
    render();
    tab("Friend");
    click(button("I have a code", byTestId("play-opponent")!));
    expect(dialog()!.querySelector("h2")?.textContent).toBe("Enter the room code");
    expect(document.activeElement).toBe(dialog()!.querySelector("input"));
    button("Watch instead", dialog()!);
  });

  it("keeps decks the server cannot take away from online play", () => {
    window.localStorage.setItem("riftbound.play.equippedDeck", tournament[0]!.id);
    render();
    expect(byTestId("play-go")!.hasAttribute("disabled")).toBe(true);
    expect(byTestId("play-why")!.textContent).toContain(
      "Online play takes Starter and saved decks.",
    );
    tab("Bot");
    expect(goHref()).toContain(`p1=${tournament[0]!.id}`);
  });
});

describe("expired session", () => {
  it("replaces the table with Sign in when the session is gone on return", async () => {
    render();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await settle();
    const expired = byTestId("play-expired")!;
    expect(expired.querySelector("h1")?.textContent).toBe("Your session expired");
    expect(expired.textContent).toContain(
      "Sign in again and you’ll come back to Play with the same deck.",
    );
    expect(button("Sign in", expired).getAttribute("href")).toBe("/login?next=%2Fplay");
    expect(byTestId("play-hub")).toBeNull();
  });
});
