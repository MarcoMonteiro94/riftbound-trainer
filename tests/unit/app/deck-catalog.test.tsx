// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedDeck } from "@/lib/db/decks";
import { STARTER_DECKS, TOURNAMENT_DECKS, type DeckList } from "@/lib/sim/cards";
import { DB_READ_TIMEOUT_MS } from "@/lib/db/read";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const listSavedDecks = vi.fn();
vi.mock("@/lib/auth/server", () => ({ getOwnerId: async () => null }));
vi.mock("@/lib/auth/guard", () => ({
  requirePageUser: async () => ({ id: "test", email: null, displayName: null }),
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/db/decks", () => ({
  listSavedDecks: (db: unknown, ownerId: unknown) => listSavedDecks(db, ownerId),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const { loadDeckCatalog } = await import("@/app/play/deck-catalog");
const { default: DecksPage } = await import("@/app/decks/page");
const { PlayScreen } = await import("@/app/play/play-screen");

const annie = STARTER_DECKS[0]!;
const annieList: DeckList = {
  legend: annie.legend,
  champion: annie.champion,
  mainDeck: annie.mainDeck.map(({ name, count }) => ({ name, count })),
  runes: annie.runes.map(({ name, count }) => ({ name, count })),
  battlefields: [...annie.battlefields],
};

const saved = (id: string, name: string, list: DeckList, isLegal: boolean): SavedDeck => ({
  id,
  name,
  legend: list.legend,
  champion: list.champion,
  format: "constructed",
  isLegal,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-02T00:00:00Z"),
  list,
});

const draftList: DeckList = { ...annieList, mainDeck: annieList.mainDeck.slice(0, 3) };
const ID_LEGAL = "11111111-1111-4111-8111-111111111111";
const ID_DRAFT = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  listSavedDecks.mockReset();
});

describe("loadDeckCatalog", () => {
  it("lists the starters first, then every saved deck, Draft included, with art and domains", async () => {
    listSavedDecks.mockResolvedValue([
      saved(ID_LEGAL, "A6 Annie", annieList, true),
      saved(ID_DRAFT, "Half built", draftList, false),
    ]);
    const { decks, unavailable } = await loadDeckCatalog();
    expect(unavailable).toBe(false);
    expect(decks.map((deck) => deck.name)).toEqual([
      ...STARTER_DECKS.map((deck) => deck.name),
      ...TOURNAMENT_DECKS.map((deck) => deck.name),
      "A6 Annie",
      "Half built",
    ]);
    const [legal, draft] = decks.slice(-2);
    expect(legal!.isLegal).toBe(true);
    expect(draft!.isLegal).toBe(false);
    for (const deck of decks) {
      expect(deck.domains.length).toBeGreaterThan(0);
      expect(deck.artUrls[0]).toBeTruthy();
    }
  });

  it("falls back to the starters and flags unavailable when the database fails", async () => {
    listSavedDecks.mockImplementation(() => {
      throw new Error("DATABASE_URL is not set");
    });
    const { decks, unavailable } = await loadDeckCatalog();
    expect(unavailable).toBe(true);
    expect(decks.map((deck) => deck.kind)).toEqual([
      ...STARTER_DECKS.map(() => "starter"),
      ...TOURNAMENT_DECKS.map(() => "tournament"),
    ]);
  });

  it("falls back to the starters when the database read hangs past the deadline", async () => {
    vi.useFakeTimers();
    try {
      listSavedDecks.mockImplementation(() => new Promise(() => {}));
      const pending = loadDeckCatalog();
      await vi.advanceTimersByTimeAsync(DB_READ_TIMEOUT_MS);
      const { decks, unavailable } = await pending;
      expect(unavailable).toBe(true);
      expect(decks.map((deck) => deck.kind)).toEqual([
        ...STARTER_DECKS.map(() => "starter"),
        ...TOURNAMENT_DECKS.map(() => "tournament"),
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("/decks", () => {
  it("renders the same decks /play lists", async () => {
    listSavedDecks.mockResolvedValue([saved(ID_LEGAL, "A6 Annie", annieList, true)]);
    const html = renderToStaticMarkup(await DecksPage())
      .replaceAll("&#x27;", "'")
      .replaceAll("&amp;", "&");
    const { decks } = await loadDeckCatalog();
    for (const deck of decks) expect(html).toContain(deck.name);
    expect(html).toContain('data-testid="deck-row"');
    expect(html).not.toContain("decks-empty");
    expect(html).not.toContain("decks-unavailable");
  });

  it("without a database shows the starters and a notice, not an error", async () => {
    listSavedDecks.mockImplementation(() => {
      throw new Error("no db");
    });
    const html = renderToStaticMarkup(await DecksPage());
    expect(html).toContain('data-testid="decks-unavailable"');
    for (const deck of STARTER_DECKS) expect(html).toContain(deck.name);
    expect(html).not.toContain("decks-empty");
  });

  it("with no saved decks the empty state offers New deck and Import list", async () => {
    listSavedDecks.mockResolvedValue([]);
    const html = renderToStaticMarkup(await DecksPage());
    const empty = html.slice(html.indexOf('data-testid="decks-empty"'));
    expect(empty).toContain('href="/decks/new"');
    expect(empty).toContain('href="/decks/import"');
    for (const deck of STARTER_DECKS) expect(html).toContain(deck.name);
  });
});

describe("/play Saved decks", () => {
  it("lists a Draft saved deck with what is missing and does not start a match with it", async () => {
    listSavedDecks.mockResolvedValue([saved(ID_DRAFT, "Half built", draftList, false)]);
    const { decks } = await loadDeckCatalog();
    window.localStorage.clear();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<PlayScreen decks={decks} />));
    act(() => container.querySelector<HTMLElement>('[aria-label^="Change your deck"]')!.click());
    const tile = document.querySelector<HTMLElement>(`[data-testid="deck-tile-${ID_DRAFT}"]`)!;
    expect(tile.textContent).toContain("Half built");
    expect(tile.textContent).toMatch(/\d+ of 40 cards/);
    act(() => tile.click());
    expect(container.querySelector('[data-testid="play-go"]')!.hasAttribute("disabled")).toBe(true);
    const fix = [...container.querySelectorAll("a")].find((a) => /^Add \d+$/.test(a.textContent!));
    expect(fix?.getAttribute("href")).toBe(`/decks/${ID_DRAFT}`);
    act(() => root.unmount());
    container.remove();
  });
});
