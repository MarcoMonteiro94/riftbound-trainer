// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayScreen } from "@/app/play/play-screen";
import { localPlayDecks, playStarterDecks } from "@/app/play/play-decks";
import { playPracticeHref } from "@/app/play/equipped-deck";
import { LOCAL_DECKS_STORAGE_KEY } from "@/app/decks/local-deck";
import {
  BOT_LEVEL_STORAGE_KEY,
  parsePracticeParams,
  practiceHref,
} from "@/app/practice/practice-params";
import { createGame, SEATS } from "@/lib/sim/engine";
import { practiceMatchSetup } from "@/lib/sim/client";
import { formatDeckText, STARTER_DECKS, deckListSchema } from "@/lib/sim/cards";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const annie = STARTER_DECKS[0]!;
// A legal list in the shape the editor stores (champion not repeated in the Main Deck).
const legalList = deckListSchema.parse({
  legend: annie.legend,
  champion: annie.champion,
  mainDeck: annie.mainDeck
    .map((e) => ({ ...e, count: e.name === annie.champion ? e.count - 1 : e.count }))
    .filter((e) => e.count > 0),
  runes: annie.runes,
  battlefields: annie.battlefields,
});
const illegalList = { ...legalList, runes: [] };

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

const seedLocal = (...records: { id: string; name: string; list: unknown }[]) =>
  window.localStorage.setItem(
    LOCAL_DECKS_STORAGE_KEY,
    JSON.stringify(records.map((r) => ({ ...r, updatedAt: 1 }))),
  );
const botLink = () =>
  new URL(
    [...container.querySelectorAll<HTMLAnchorElement>("a")].find(
      (a) => a.textContent === "Play vs Bot",
    )!.href,
    "http://x",
  );
const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (element: Element) => act(() => (element as HTMLElement).click());
/** A button of one side of the table: "Bot" is also the name of a mode tab. */
const press = (label: string, side = "play-opponent") => {
  const found = [...byTestId(side)!.querySelectorAll<HTMLButtonElement>("button")].find(
    (x) => x.textContent === label,
  );
  expect(found, label).toBeDefined();
  click(found!);
};
const pickDeck = (side: string, open: string, id: string) => {
  press(open, side);
  click(byTestId(`deck-tile-${id}`)!);
};
const render = (decks = playStarterDecks()) => {
  window.localStorage.setItem("riftbound.play.mode", "bot");
  act(() => root.render(<PlayScreen decks={decks} />));
};

describe("first player override", () => {
  it("forces the First Player and still deals the opening hands", () => {
    const base = practiceMatchSetup(5, { p1: "annie", p2: "garen" });
    const natural = createGame(base.config, base.defs, base.rules);
    for (const seat of SEATS) {
      const forced = practiceMatchSetup(5, { p1: "annie", p2: "garen" }, [], seat);
      const state = createGame(forced.config, forced.defs, forced.rules);
      expect(state.turn.firstPlayer).toBe(seat);
      expect(state.players.p1.hand).toHaveLength(natural.players.p1.hand.length);
      expect(state.players.p2.hand).toHaveLength(natural.players.p2.hand.length);
    }
  });
});

describe("practice params: first", () => {
  it("round-trips ?first and rejects unknown values", () => {
    const parsed = parsePracticeParams(new URLSearchParams("seed=3&first=p2"));
    expect(parsed).toMatchObject({ kind: "seed", first: "p2" });
    expect(practiceHref(3, undefined, "bot", "normal", "p2")).toContain("first=p2");
    expect(parsePracticeParams(new URLSearchParams("seed=3&first=me"))).toMatchObject({
      kind: "invalid",
    });
  });
});

describe("/play pre-match", () => {
  it("lists local drafts, the illegal ones too, which cannot start a match", () => {
    seedLocal(
      { id: "local-a", name: "Local Annie", list: legalList },
      { id: "local-b", name: "Broken", list: illegalList },
    );
    render();
    press("Change deck", "play-you");
    expect(byTestId("deck-tile-local-a")!.textContent).toContain("Local draft");
    expect(byTestId("deck-tile-local-b")!.textContent).toContain("Not legal yet");
    click(byTestId("deck-tile-local-b")!);
    expect(byTestId("play-go")!.hasAttribute("disabled")).toBe(true);
  });

  it("uses a local draft as your deck in Play vs Bot", () => {
    seedLocal({ id: "local-a", name: "Local Annie", list: legalList });
    render();
    pickDeck("play-you", "Change deck", "local-a");
    expect(botLink().searchParams.get("p1")).toBe("local-a");
  });

  it("carries opponent deck, bot level and First Player into the link", () => {
    seedLocal({ id: "local-a", name: "Local Annie", list: legalList });
    render();
    pickDeck("play-opponent", "Change bot’s deck", "local-a");
    press("Hard");
    press("Me");
    const url = botLink();
    expect(url.searchParams.get("p2")).toBe("local-a");
    expect(url.searchParams.get("level")).toBe("dificil");
    expect(url.searchParams.get("first")).toBe("p1");
    press("Bot");
    expect(botLink().searchParams.get("first")).toBe("p2");
    press("Random");
    expect(botLink().searchParams.has("first")).toBe(false);
  });

  it("keeps the other starter as the default opponent", () => {
    render();
    pickDeck("play-you", "Change deck", "garen");
    expect(botLink().searchParams.get("p1")).toBe("garen");
    expect(botLink().searchParams.get("p2")).toBe("annie");
  });

  it("starts from the remembered level and offers Surprise me over any playable deck", () => {
    window.localStorage.setItem(BOT_LEVEL_STORAGE_KEY, "mestre");
    render();
    expect(botLink().searchParams.get("level")).toBe("mestre");
    pickDeck("play-opponent", "Change bot’s deck", "surprise");
    expect(["annie", "garen"]).toContain(botLink().searchParams.get("p2"));
  });

  it("warns about cards without scripts on either deck", () => {
    const decks = playStarterDecks().map((d, i) => (i === 1 ? { ...d, unscriptedCount: 2 } : d));
    render(decks);
    expect(byTestId("play-opponent")!.textContent).toContain(
      "2 cards have no effect in the game yet.",
    );
    expect(byTestId("play-you")!.textContent).not.toContain("no effect");
  });

  it("localPlayDecks reports the unscripted count and marks illegal lists", () => {
    const views = localPlayDecks([
      { id: "local-a", name: "A", list: legalList },
      { id: "local-b", name: "B", list: illegalList },
    ]);
    expect(views.map((v) => [v.id, v.isLegal])).toEqual([
      ["local-a", true],
      ["local-b", false],
    ]);
    expect(views[0]!.kind).toBe("local");
    expect(views[0]!.unscriptedCount).toBe(0);
    expect(views[0]!.editHref).toBe("/decks/local/local-a");
    expect(formatDeckText(annie)).toBeTruthy();
  });

  it("playPracticeHref accepts p2 and first", () => {
    const url = new URL(
      playPracticeHref({
        seed: 1,
        opponent: "bot",
        equippedId: "annie",
        p2: "x",
        first: "p2",
        level: "dificil",
      }),
      "http://x",
    );
    expect(url.searchParams.get("p2")).toBe("x");
    expect(url.searchParams.get("first")).toBe("p2");
    expect(url.searchParams.get("level")).toBe("dificil");
  });
});
