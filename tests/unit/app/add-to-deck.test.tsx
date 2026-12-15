// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AddToDeck } from "@/app/cards/add-to-deck";
import type { EditableDeck } from "@/app/cards/editable-decks";
import { findCatalogCard, getCardCatalog, STARTER_DECKS } from "@/lib/sim/cards";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const catalog = getCardCatalog();
const annie = STARTER_DECKS[0]!;
const garen = STARTER_DECKS[1]!;

const deck = (id: string, name: string, legend: string, champion: string): EditableDeck => ({
  id,
  name,
  list: {
    legend,
    champion,
    mainDeck: [],
    runes: [],
    battlefields: [],
  },
});

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (ui: React.ReactElement) => act(() => root.render(ui));

const open = () =>
  act(() => (container.querySelector('[data-testid="add-to-deck-open"]') as HTMLElement).click());

describe("AddToDeck", () => {
  it("lists compatible decks with a clear href, and explains the blocked ones", () => {
    const card = findCatalogCard("Incinerate")!;
    render(
      <AddToDeck
        card={card}
        catalog={catalog}
        decks={[
          deck("annie-1", "My Annie", annie.legend, annie.champion),
          deck("garen-1", "My Garen", garen.legend, garen.champion),
        ]}
      />,
    );
    expect(container.querySelector('[data-testid="add-to-deck"]')).toBeNull();
    open();
    const add = container.querySelector('a[aria-label="Add Incinerate to My Annie"]');
    expect(add?.getAttribute("href")).toBe("/decks/annie-1?add=Incinerate");
    const blocked = container.querySelector('[data-testid="deck-blocked"]');
    expect(blocked?.textContent).toContain("My Garen");
    expect(blocked?.textContent).toContain("domain identity");
    expect(container.textContent).toContain("Incinerate is outside");
  });

  it("links local drafts to the local editor route", () => {
    const card = findCatalogCard("Incinerate")!;
    render(
      <AddToDeck
        card={card}
        catalog={catalog}
        decks={[
          { ...deck("local-abc", "Offline Annie", annie.legend, annie.champion), local: true },
        ]}
      />,
    );
    open();
    expect(
      container
        .querySelector('a[aria-label="Add Incinerate to Offline Annie"]')
        ?.getAttribute("href"),
    ).toBe("/decks/local/local-abc?add=Incinerate");
  });

  it("offers a new deck for a Legend instead of adding it to an existing one", () => {
    const card = findCatalogCard(annie.legend)!;
    render(
      <AddToDeck
        card={card}
        catalog={catalog}
        decks={[deck("annie-1", "My Annie", annie.legend, annie.champion)]}
      />,
    );
    open();
    const newDeck = container.querySelector('[data-testid="new-deck-link"]');
    expect(newDeck?.textContent).toBe("New deck with this Legend");
    expect(newDeck?.getAttribute("href")).toBe(
      `/decks/new?add=${encodeURIComponent(annie.legend)}`,
    );
    expect(container.querySelector('a[aria-label^="Add "]')).toBeNull();
  });

  it("offers Build a deck with this card and explains when no saved decks are available", () => {
    const card = findCatalogCard("Incinerate")!;
    render(<AddToDeck card={card} catalog={catalog} decks={[]} savedDecksUnavailable />);
    open();
    expect(container.querySelector('[data-testid="no-editable-decks"]')?.textContent).toContain(
      "Saved decks are unavailable",
    );
    expect(container.querySelector('[data-testid="new-deck-link"]')?.textContent).toBe(
      "Build a deck with this card",
    );
    expect(container.querySelector('[data-testid="new-deck-link"]')?.getAttribute("href")).toBe(
      "/decks/new?add=Incinerate",
    );
  });
});
