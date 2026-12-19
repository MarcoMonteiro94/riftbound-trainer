// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayHub } from "@/app/play/play-hub";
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
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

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
const press = (label: string) => {
  const b = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
    (x) => x.textContent === label,
  );
  expect(b, label).toBeDefined();
  act(() => b!.click());
};
const render = () =>
  act(() => root.render(<PlayHub decks={playStarterDecks()} savedDecksUnavailable={false} />));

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

describe("hub pre-match", () => {
  it("lists legal local drafts as playable and hides illegal ones", () => {
    seedLocal(
      { id: "local-a", name: "Local Annie", list: legalList },
      { id: "local-b", name: "Broken", list: illegalList },
    );
    render();
    expect(container.textContent).toContain("Local Annie");
    expect(container.textContent).not.toContain("Broken");
    expect(container.textContent).toContain("3 decks ready to play");
    const play = [...container.querySelectorAll<HTMLAnchorElement>("a")].find(
      (a) => a.getAttribute("aria-label") === "Play Local Annie",
    );
    expect(new URL(play!.href, "http://x").searchParams.get("p1")).toBe("local-a");
  });

  it("equips a local draft and Play vs Bot uses it", () => {
    seedLocal({ id: "local-a", name: "Local Annie", list: legalList });
    render();
    press("Equip");
    const equip = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Equip Local Annie"]',
    );
    act(() => equip!.click());
    expect(botLink().searchParams.get("p1")).toBe("local-a");
  });

  it("carries opponent deck, bot level and First Player into the link", () => {
    seedLocal({ id: "local-a", name: "Local Annie", list: legalList });
    render();
    const select = container.querySelector<HTMLSelectElement>("#setup-opponent")!;
    act(() => {
      select.value = "local-a";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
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

  it("starter and saved deck shortcuts carry opponent, level and First Player from Match setup", () => {
    seedLocal({ id: "local-a", name: "Local Annie", list: legalList });
    render();
    const select = container.querySelector<HTMLSelectElement>("#setup-opponent")!;
    act(() => {
      select.value = "local-a";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    press("Master");
    press("Me");
    const links = [...container.querySelectorAll<HTMLAnchorElement>("a")];
    const byLabel = (label: string) => {
      const link = links.find((a) => a.getAttribute("aria-label") === label);
      expect(link, label).toBeDefined();
      return new URL(link!.href, "http://x");
    };
    for (const label of ["Play Annie – Dark Child", "Play Garen – Might of Demacia"]) {
      const url = byLabel(label);
      expect(url.searchParams.get("p2")).toBe("local-a");
      expect(url.searchParams.get("level")).toBe("mestre");
      expect(url.searchParams.get("first")).toBe("p1");
    }
    const saved = byLabel("Play Local Annie");
    expect(saved.searchParams.get("p1")).toBe("local-a");
    expect(saved.searchParams.get("p2")).toBe("local-a");
    expect(saved.searchParams.get("level")).toBe("mestre");
    expect(saved.searchParams.get("first")).toBe("p1");
    const bot = botLink();
    expect(bot.searchParams.get("p2")).toBe("local-a");
    expect(bot.searchParams.get("level")).toBe("mestre");
    expect(bot.searchParams.get("first")).toBe("p1");
  });

  it("starter shortcuts keep the other starter as the default opponent", () => {
    render();
    const garen = [...container.querySelectorAll<HTMLAnchorElement>("a")].find(
      (a) => a.getAttribute("aria-label") === "Play Garen – Might of Demacia",
    )!;
    const url = new URL(garen.href, "http://x");
    expect(url.searchParams.get("p1")).toBe("garen");
    expect(url.searchParams.get("p2")).toBe("annie");
  });

  it("starts from the remembered level and offers Surprise me over any playable deck", () => {
    window.localStorage.setItem(BOT_LEVEL_STORAGE_KEY, "mestre");
    render();
    expect(botLink().searchParams.get("level")).toBe("mestre");
    const select = container.querySelector<HTMLSelectElement>("#setup-opponent")!;
    act(() => {
      select.value = "surprise";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(["annie", "garen"]).toContain(botLink().searchParams.get("p2"));
  });

  it("warns about cards without scripts on either deck", () => {
    const decks = playStarterDecks().map((d, i) => (i === 1 ? { ...d, unscriptedCount: 2 } : d));
    act(() => root.render(<PlayHub decks={decks} savedDecksUnavailable={false} />));
    expect(
      container.querySelector('[data-testid="setup-warning-opponent"]')?.textContent,
    ).toContain("2 cards have no rules scripts");
    expect(container.querySelector('[data-testid="setup-warning-you"]')).toBeNull();
  });

  it("localPlayDecks reports the unscripted count and skips illegal lists", () => {
    const views = localPlayDecks([
      { id: "local-a", name: "A", list: legalList },
      { id: "local-b", name: "B", list: illegalList },
    ]);
    expect(views.map((v) => v.id)).toEqual(["local-a"]);
    expect(views[0]!.kind).toBe("local");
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
