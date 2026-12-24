// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  catalogCardsByNames,
  deckCatalogPage,
  getCardCatalog,
  parseDeckCatalogQuery,
  STARTER_DECKS,
  toCatalogIndex,
} from "@/lib/sim/cards";
import { UNSCRIPTED_CARD, unsupportedCatalogCard } from "../cards/fixtures/unsupported-card";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const replace = vi.fn();
const push = vi.fn();
const createDeckAction = vi.fn();
const updateDeckAction = vi.fn();
const deleteDeckAction = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push }) }));
vi.mock("@/app/decks/actions", () => ({
  createDeckAction: (input: unknown) => createDeckAction(input),
  updateDeckAction: (input: unknown) => updateDeckAction(input),
  deleteDeckAction: (id: unknown) => deleteDeckAction(id),
}));

const { DeckEditor } = await import("@/app/decks/deck-editor");

let root: Root | null = null;
let host: HTMLElement;

function render(ui: ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

const byId = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement;
const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
const buttonByText = (name: string) =>
  [...host.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  ) as HTMLButtonElement | undefined;
const tile = (name: string) =>
  host.querySelector(`[data-testid="card-tile"][data-card-name="${name}"]`) as HTMLElement | null;
const click = (el: HTMLElement | undefined) => {
  if (!el) throw new Error("element not found");
  return act(async () => el.click());
};

function type(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
    );
  });
}

const annie = STARTER_DECKS[0]!;
const catalog = [...getCardCatalog(), unsupportedCatalogCard()];
const index = toCatalogIndex(catalog);
const originalFetch = globalThis.fetch;

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function chooseLegendAndChampion() {
  type(byId("legend-select") as HTMLSelectElement, annie.legend);
  type(byId("champion-select") as HTMLSelectElement, annie.champion);
}

beforeEach(() => {
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/decks/catalog") {
      return Response.json(deckCatalogPage(catalog, parseDeckCatalogQuery(url.searchParams)));
    }
    if (url.pathname === "/api/cards/details") {
      return Response.json(catalogCardsByNames(catalog, url.searchParams.getAll("name")));
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  replace.mockReset();
  push.mockReset();
  createDeckAction.mockReset();
  updateDeckAction.mockReset();
  deleteDeckAction.mockReset();
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  act(() => root?.unmount());
  host.remove();
  root = null;
});

describe("DeckEditor workspace", () => {
  it("starts with an inviting empty catalog and a disabled Save until setup is complete", () => {
    render(<DeckEditor initial={null} catalog={index} />);
    expect(byId("catalog-empty").textContent).toContain("Choose a Legend");
    expect(byId("legality").getAttribute("data-legal")).toBe("false");
    expect(byId("legality-status").textContent).toContain("Draft");
    expect(buttonByText("Save deck")?.getAttribute("aria-disabled")).toBe("true");
  });

  it("shows real card art and filters the catalog by domain", async () => {
    render(<DeckEditor initial={null} catalog={index} />);
    chooseLegendAndChampion();
    await settle();
    await click(buttonByText("Fury"));
    await settle();
    expect(byId("domain-filters").querySelector('[aria-pressed="true"]')?.textContent).toContain(
      "Fury",
    );
    const fury = all('[data-testid="card-tile"]');
    expect(fury.length).toBeGreaterThan(0);
    for (const el of fury) expect(el.getAttribute("data-card-domains")).toContain("fury");
    expect(all('[data-testid="card-art"]').length).toBeGreaterThan(0);
    await click(buttonByText("Chaos"));
    await settle();
    const chaos = all('[data-testid="card-tile"]');
    expect(chaos.length).toBeGreaterThan(0);
    for (const el of chaos) expect(el.getAttribute("data-card-domains")).toContain("chaos");
    const chaosCount = Number(byId("catalog-count").textContent?.split(" ")[0]);
    await click(buttonByText("All"));
    await settle();
    expect(byId("domain-filters").querySelector('[aria-pressed="true"]')?.textContent).toContain(
      "All",
    );
    const allCount = Number(byId("catalog-count").textContent?.split(" ")[0]);
    expect(allCount).toBeGreaterThan(chaosCount);
  });

  it("updates counts, curve, breakdown and the domain filter live when adding and removing", async () => {
    render(<DeckEditor initial={null} catalog={index} />);
    chooseLegendAndChampion();
    await settle();
    await click(buttonByText("Fury"));
    await settle();
    await type(host.querySelector('input[type="search"]') as HTMLInputElement, "Incinerate");
    await settle();
    expect(tile("Incinerate")).not.toBeNull();
    await click(tile("Incinerate")!.querySelector('[aria-label="Add Incinerate"]') as HTMLElement);
    await click(tile("Incinerate")!.querySelector('[aria-label="Add Incinerate"]') as HTMLElement);
    expect(byId("counter-main").textContent).toBe("3/40");
    const curve = all('[data-testid="curve-bar"]').map((b) => Number(b.dataset.count));
    expect(curve[2]).toBe(2);
    expect(byId("breakdown-fury").textContent).toContain("3");
    expect(byId("breakdown-spell").textContent).toContain("2");
    expect(byId("breakdown-unit").textContent).toContain("1");
    await click(
      tile("Incinerate")!.querySelector('[aria-label="Remove Incinerate"]') as HTMLElement,
    );
    expect(byId("counter-main").textContent).toBe("2/40");
    expect(all('[data-testid="curve-bar"]').map((b) => Number(b.dataset.count))[2]).toBe(1);
  });

  it("shows validation chips and lets Save respect the existing rules", async () => {
    render(<DeckEditor initial={null} catalog={index} />);
    chooseLegendAndChampion();
    await settle();
    await type(
      host.querySelector('input[placeholder="Name your deck"]') as HTMLInputElement,
      "Mine",
    );
    expect(buttonByText("Save deck")?.getAttribute("aria-disabled")).toBe("false");
    await type(host.querySelector('input[type="search"]') as HTMLInputElement, "Incinerate");
    await settle();
    for (let i = 0; i < 4; i++)
      await click(
        tile("Incinerate")!.querySelector('[aria-label="Add Incinerate"]') as HTMLElement,
      );
    expect(byId("counter-main").textContent).toBe("4/40");
    expect(byId("legality-status").textContent).toContain("Draft");
    expect(byId("issues").textContent).toContain("minimum is 40");
    expect(byId("deck-notice").textContent).toContain("at most 3 copies");
  });

  it("warns without blocking when adding a card with no rules script and summarizes support", async () => {
    render(<DeckEditor initial={null} catalog={index} />);
    chooseLegendAndChampion();
    await settle();
    await type(host.querySelector('input[type="search"]') as HTMLInputElement, UNSCRIPTED_CARD);
    await settle();
    const unsupportedCard = tile(UNSCRIPTED_CARD)!;
    expect(unsupportedCard.querySelector('[data-testid="rules-support"]')?.textContent).toBe(
      "No rules script",
    );
    expect(byId("support-summary").textContent).toBe("Trainer-ready");
    await click(
      unsupportedCard.querySelector(`[aria-label="Add ${UNSCRIPTED_CARD}"]`) as HTMLElement,
    );
    expect(byId("deck-notice").getAttribute("data-tone")).toBe("warning");
    expect(byId("deck-notice").textContent).toContain(`${UNSCRIPTED_CARD} has no rules script`);
    expect(byId("support-summary").textContent).toBe("1 of 40 cards not trainer-ready");
    expect(byId("counter-main").textContent).toBe("2/40");

    await type(host.querySelector('input[type="search"]') as HTMLInputElement, "Incinerate");
    await settle();
    await click(tile("Incinerate")!.querySelector('[aria-label="Add Incinerate"]') as HTMLElement);
    expect(byId("deck-notice").textContent).toBe("");
    expect(byId("support-summary").textContent).toBe("1 of 40 cards not trainer-ready");
    const incinerate = tile("Incinerate")!;
    expect(incinerate.querySelector('[data-testid="rules-support"]')?.textContent).toBe(
      "Trainer-ready",
    );
  });

  it("renders the saved legal deck as legal, with Play in practice and the breakdown", async () => {
    render(
      <DeckEditor
        initial={{
          id: "deck-1",
          name: "Annie",
          legend: annie.legend,
          champion: annie.champion,
          format: "duel",
          isLegal: true,
          createdAt: new Date(0),
          updatedAt: new Date(0),
          list: {
            ...annie,
            mainDeck: annie.mainDeck.filter((e) => e.name !== annie.champion),
          },
        }}
        catalog={index}
      />,
    );
    await settle();
    expect(byId("legality").getAttribute("data-legal")).toBe("true");
    expect(byId("legality-status").textContent).toBe("Legal deck");
    expect(byId("counter-main").textContent).toBe("40/40");
    expect(byId("counter-runes").textContent).toBe("12/12");
    expect(byId("counter-battlefields").textContent).toBe("3/3");
    expect(host.querySelector('a[href^="/practice?p1=deck-1"]')).not.toBeNull();
    expect(byId("breakdown-types").textContent).toContain("Units");
    expect(byId("breakdown-domains").textContent).toContain("Fury");
  });

  it("always offers Play in practice; illegal decks show what is missing first", async () => {
    render(<DeckEditor initial={null} catalog={index} />);
    const cta = () => byId("play-cta");
    expect(cta().tagName).toBe("BUTTON");
    expect(cta().getAttribute("aria-disabled")).toBe("true");
    expect(byId("play-missing").textContent).toBe("Choose a Legend to play.");

    type(byId("legend-select") as HTMLSelectElement, annie.legend);
    expect(byId("play-missing").textContent).toBe("Choose a Chosen Champion to play.");
    type(byId("champion-select") as HTMLSelectElement, annie.champion);
    expect(byId("play-missing").textContent).toMatch(/Fix \d+ issues? to play\./);
    expect(cta().getAttribute("aria-disabled")).toBe("true");
  });

  it("saves a dirty legal deck before playing it", async () => {
    updateDeckAction.mockResolvedValue({
      ok: true,
      value: {
        deck: {
          id: "deck-1",
          name: "Annie",
          legend: annie.legend,
          champion: annie.champion,
          format: "duel",
          isLegal: true,
          createdAt: new Date(0),
          updatedAt: new Date(0),
          list: {
            ...annie,
            mainDeck: annie.mainDeck.filter((e) => e.name !== annie.champion),
          },
        },
        issues: [],
      },
    });
    render(
      <DeckEditor
        initial={{
          id: "deck-1",
          name: "Annie",
          legend: annie.legend,
          champion: annie.champion,
          format: "duel",
          isLegal: true,
          createdAt: new Date(0),
          updatedAt: new Date(0),
          list: {
            ...annie,
            mainDeck: annie.mainDeck.filter((e) => e.name !== annie.champion),
          },
        }}
        catalog={index}
      />,
    );
    expect(byId("play-cta").tagName).toBe("A");
    expect(byId("play-cta").getAttribute("href")).toBe("/practice?p1=deck-1");

    await type(host.querySelector('input[type="search"]') as HTMLInputElement, "Flash");
    await settle();
    await click(tile("Flash")!.querySelector('[aria-label="Add Flash"]') as HTMLElement);
    expect(byId("play-cta").tagName).toBe("BUTTON");
    expect(byId("play-cta").textContent).toBe("Save & play");

    await act(async () => {
      byId("play-cta").click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(updateDeckAction).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/practice?p1=deck-1");
  });

  it("applies ?add= to an existing deck and shows a clear notice when the card is blocked", async () => {
    const legal = {
      ...annie,
      mainDeck: annie.mainDeck.filter((e) => e.name !== annie.champion),
    };
    render(
      <DeckEditor
        initial={{
          id: "deck-1",
          name: "Annie",
          legend: annie.legend,
          champion: annie.champion,
          format: "duel",
          isLegal: true,
          createdAt: new Date(0),
          updatedAt: new Date(0),
          list: legal,
        }}
        catalog={index}
        initialAdd="Flash"
      />,
    );
    expect(byId("counter-main").textContent).toBe("41 (min 40)");
    const row = host.querySelector('[data-testid="deck-entry"][data-card-name="Flash"]')!;
    expect(row.querySelector('[data-testid="entry-count"]')?.textContent).toBe("3");

    act(() => root?.unmount());
    host.remove();
    root = null;

    render(
      <DeckEditor
        initial={{
          id: "deck-2",
          name: "Annie",
          legend: annie.legend,
          champion: annie.champion,
          format: "duel",
          isLegal: false,
          createdAt: new Date(0),
          updatedAt: new Date(0),
          list: {
            legend: annie.legend,
            champion: annie.champion,
            mainDeck: [],
            runes: [],
            battlefields: [],
          },
        }}
        catalog={index}
        initialAdd="Garen - Rugged"
      />,
    );
    expect(byId("deck-notice").textContent).toContain("domain identity");
    expect(byId("counter-main").textContent).toBe("1/40");
  });

  it("starts a new deck with a Legend from ?add= and waits for a Legend before adding a card", async () => {
    render(<DeckEditor initial={null} catalog={index} initialAdd={annie.legend} />);
    expect((byId("legend-select") as HTMLSelectElement).value).toBe(annie.legend);

    act(() => root?.unmount());
    host.remove();
    root = null;

    render(<DeckEditor initial={null} catalog={index} initialAdd="Incinerate" />);
    expect(byId("pending-add").textContent).toBe("Choose a Legend to add Incinerate.");
    expect(byId("counter-main").textContent).toBe("0/40");
    chooseLegendAndChampion();
    expect(byId("counter-main").textContent).toBe("2/40");
    expect(byId("pending-add")).toBeNull();
    const row = host.querySelector('[data-testid="deck-entry"][data-card-name="Incinerate"]')!;
    expect(row.querySelector('[data-testid="entry-count"]')?.textContent).toBe("1");
  });

  it("shows one error state with Try again when the catalog fails and recovers on retry", async () => {
    let fail = true;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/decks/catalog") {
        if (fail) return new Response(null, { status: 500 });
        return Response.json(deckCatalogPage(catalog, parseDeckCatalogQuery(url.searchParams)));
      }
      if (url.pathname === "/api/cards/details") {
        return Response.json(catalogCardsByNames(catalog, url.searchParams.getAll("name")));
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    render(<DeckEditor initial={null} catalog={index} />);
    type(byId("legend-select") as HTMLSelectElement, annie.legend);
    await settle();
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Couldn't load cards.");
    expect(host.textContent).not.toContain("Loading cards…");
    expect(host.textContent).not.toContain("No cards match.");
    expect(host.querySelector('[data-testid="catalog-no-results"]')).toBeNull();

    fail = false;
    await click(buttonByText("Try again"));
    await settle();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).not.toContain("Loading cards…");
    expect(all('[data-testid="card-tile"]').length).toBeGreaterThan(0);
  });

  it("offers Try again when Show more fails without clearing the grid", async () => {
    let failMore = true;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/decks/catalog") {
        const query = parseDeckCatalogQuery(url.searchParams);
        if (failMore && query.offset > 0) return new Response(null, { status: 500 });
        const page = deckCatalogPage(catalog, query);
        if (query.offset === 0) {
          const first = page.cards.slice(0, 1);
          return Response.json({ total: page.total, cards: first });
        }
        return Response.json(page);
      }
      if (url.pathname === "/api/cards/details") {
        return Response.json(catalogCardsByNames(catalog, url.searchParams.getAll("name")));
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    render(<DeckEditor initial={null} catalog={index} />);
    chooseLegendAndChampion();
    await settle();
    expect(all('[data-testid="card-tile"]').length).toBeGreaterThan(0);
    const more = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.startsWith("Show more"),
    );
    await click(more);
    await settle();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Couldn't load cards.");
    expect(all('[data-testid="card-tile"]').length).toBeGreaterThan(0);
    failMore = false;
    await click(buttonByText("Try again"));
    await settle();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(all('[data-testid="card-tile"]').length).toBeGreaterThan(1);
  });

  it("switches between Cards and Deck panes on mobile", async () => {
    render(<DeckEditor initial={null} catalog={index} />);
    const editor = byId("deck-editor");
    expect(editor.dataset.pane).toBe("cards");
    const deckTab = [...host.querySelectorAll('[role="tab"]')].find(
      (t) => t.textContent?.trim() === "Deck",
    ) as HTMLElement;
    await click(deckTab);
    expect(editor.dataset.pane).toBe("deck");
    expect(deckTab.getAttribute("aria-selected")).toBe("true");
    const cardsTab = [...host.querySelectorAll('[role="tab"]')].find(
      (t) => t.textContent?.trim() === "Cards",
    ) as HTMLElement;
    await click(cardsTab);
    expect(editor.dataset.pane).toBe("cards");
  });

  it("builds and edits the sideboard with n/10 and a Sideboard catalog tab (#1486)", async () => {
    render(<DeckEditor initial={null} catalog={index} />);
    chooseLegendAndChampion();
    await settle();
    expect(byId("counter-sideboard").textContent).toBe("0/10");
    expect(byId("sideboard-count").textContent).toBe("0/10");
    expect(byId("sideboard-group").textContent).toContain("No sideboard cards yet.");

    const slotTabs = host.querySelector('[aria-label="Deck section"]')!;
    const sideboardTab = [...slotTabs.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "Sideboard",
    )!;
    await click(sideboardTab);
    await type(host.querySelector('input[type="search"]') as HTMLInputElement, "Abandon");
    await settle();
    const abandonTile = tile("Abandon")!;
    await click(abandonTile.querySelector('[aria-label="Add Abandon"]') as HTMLElement);
    expect(byId("counter-sideboard").textContent).toBe("1/10");
    expect(byId("sideboard-count").textContent).toBe("1/10");
    const row = host.querySelector('[data-testid="sideboard-entry"][data-card-name="Abandon"]')!;
    expect(row.querySelector('[data-testid="entry-count"]')?.textContent).toBe("1");

    await click(row.querySelector('[aria-label="Add one Abandon"]') as HTMLElement);
    expect(byId("sideboard-count").textContent).toBe("2/10");
    await click(row.querySelector('[aria-label="Remove one Abandon"]') as HTMLElement);
    await click(row.querySelector('[aria-label="Remove one Abandon"]') as HTMLElement);
    expect(byId("sideboard-count").textContent).toBe("0/10");
    expect(byId("sideboard-group").textContent).toContain("No sideboard cards yet.");
  });

  it("opens a saved deck whose sideboard became invalid and says why (#1486)", async () => {
    const names = [
      "Abandon",
      "Acceptable Losses",
      "Against the Odds",
      "An Offer You Can't Refuse",
      "Ancient Warmonger",
      "Angle Shot",
      "Angler Beast",
      "Angler Wyrm",
      "Antagonistic Apparatus",
      "Arena Kingpin",
      "Armed Assailant",
    ];
    render(
      <DeckEditor
        initial={{
          id: "deck-side",
          name: "Big sideboard",
          legend: annie.legend,
          champion: annie.champion,
          format: "duel",
          isLegal: true,
          createdAt: new Date(0),
          updatedAt: new Date(0),
          list: {
            ...annie,
            sideboard: names.map((name) => ({ name, count: 1 })),
          },
        }}
        catalog={index}
      />,
    );
    await settle();
    expect(byId("legality").getAttribute("data-legal")).toBe("false");
    expect(byId("legality-status").textContent).toContain("Draft");
    expect(byId("issues").textContent).toContain("The Sideboard has 11 cards; the maximum is 10.");
    expect(byId("counter-sideboard").textContent).toBe("11/10");
    expect(all('[data-testid="sideboard-entry"]')).toHaveLength(11);
  });

  it("opens a prefilled list from /stats in the Deck pane (#1290)", () => {
    const list = {
      legend: annie.legend,
      champion: annie.champion,
      mainDeck: annie.mainDeck,
      runes: annie.runes,
      battlefields: annie.battlefields,
    };
    render(<DeckEditor initial={null} catalog={index} prefill={{ name: "", list }} />);
    expect(byId("deck-editor").dataset.pane).toBe("deck");
    expect((byId("legend-select") as HTMLSelectElement).value).toBe(annie.legend);
    expect(byId("champion-select")).toHaveProperty("value", annie.champion);
    const row = host.querySelector('[data-testid="deck-entry"][data-card-name="Pouty Poro"]')!;
    expect(row.querySelector('[data-testid="entry-count"]')?.textContent).toBe("3");
    expect(byId("counter-main").textContent).toContain(
      String(annie.mainDeck.reduce((sum, e) => sum + e.count, 0)),
    );
    expect(byId("unsaved-indicator")).not.toBeNull();
  });
});
