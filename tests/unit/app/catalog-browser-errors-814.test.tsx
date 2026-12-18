// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryEntry } from "@/lib/sim/cards";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const nav = vi.hoisted(() => ({ search: "" }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/cards",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("@/app/decks/local-deck", () => ({ useLocalDecks: () => null }));
vi.mock("@/components/cards", () => ({
  DomainGlyph: () => null,
  LibraryCard: ({ card }: { card: { name: string } }) => (
    <li data-testid="card-tile">{card.name}</li>
  ),
}));
vi.mock("@/app/cards/add-to-deck", () => ({ AddToDeck: () => null }));

const { CatalogBrowser } = await import("@/app/cards/catalog-browser");
const { parseCatalogFilters } = await import("@/lib/sim/cards");

const entry = (name: string) => ({ card: { name }, variants: [] }) as unknown as LibraryEntry;
const pageEntries = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => entry(`${prefix} ${i}`));

const mounted: { el: HTMLElement; root: ReturnType<typeof createRoot> }[] = [];
const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
const click = async (el: Element) => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await flush();
};
const tiles = () => document.querySelectorAll('[data-testid="card-tile"]');
const alert = () => document.querySelector('[role="alert"]');

function render(search: string) {
  nav.search = search;
  const initialEntries = pageEntries("card", 24);
  const element = (
    <CatalogBrowser
      initialFilters={parseCatalogFilters(new URLSearchParams(search))}
      facets={{ keywords: [], sets: [] }}
      catalogSize={48}
      initialTotal={48}
      initialEntries={initialEntries}
      catalog={[]}
    />
  );
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  mounted.push({ el, root });
  act(() => root.render(element));
  return {
    rerender(nextSearch: string) {
      nav.search = nextSearch;
      act(() =>
        root.render(
          <CatalogBrowser
            initialFilters={parseCatalogFilters(new URLSearchParams(nextSearch))}
            facets={{ keywords: [], sets: [] }}
            catalogSize={48}
            initialTotal={48}
            initialEntries={initialEntries}
            catalog={[]}
          />,
        ),
      );
    },
  };
}

const okPage = (entries: LibraryEntry[], total: number) =>
  ({
    ok: true,
    json: () => Promise.resolve({ total, entries }),
  }) as Response;

beforeEach(() => {
  nav.search = "";
  window.scrollTo = vi.fn();
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => {
  for (const { el, root } of mounted.splice(0)) {
    act(() => root.unmount());
    el.remove();
  }
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("CatalogBrowser error recovery (#814)", () => {
  it("Try again after a failed Show more refetches the same offset and appends the page", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce({ ok: false } as Response)
      .mockResolvedValueOnce(okPage(pageEntries("next", 24), 48));
    render("");
    const more = document.querySelector<HTMLButtonElement>("button[aria-busy]")!;
    expect(more.textContent).toContain("Show more");
    await click(more);
    expect(alert()?.textContent).toContain("Couldn't load cards.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const firstUrl = new URL(String(fetchMock.mock.calls[0]![0]), "http://localhost");
    expect(firstUrl.searchParams.get("offset")).toBe("24");

    const retry = Array.from(alert()!.querySelectorAll("button")).find(
      (b) => b.textContent === "Try again",
    )!;
    await click(retry);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondUrl = new URL(String(fetchMock.mock.calls[1]![0]), "http://localhost");
    expect(secondUrl.searchParams.get("offset")).toBe("24");
    expect(alert()).toBeNull();
    expect(tiles()).toHaveLength(48);
  });

  it("a failed filter change hides the old grid, clears aria-busy and Try again recovers", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce({ ok: false } as Response)
      .mockResolvedValueOnce(okPage(pageEntries("spell", 24), 53));
    const view = render("");
    expect(tiles()).toHaveLength(24);

    view.rerender("type=spell");
    await flush();

    expect(alert()?.textContent).toContain("Couldn't load cards.");
    expect(tiles()).toHaveLength(0);
    const grid = document.querySelector('[data-testid="card-grid"]')!;
    expect(grid.getAttribute("aria-busy")).toBe("false");

    const retry = Array.from(alert()!.querySelectorAll("button")).find(
      (b) => b.textContent === "Try again",
    )!;
    await click(retry);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const url = new URL(String(fetchMock.mock.calls[1]![0]), "http://localhost");
    expect(url.searchParams.get("type")).toBe("spell");
    expect(alert()).toBeNull();
    expect(tiles()).toHaveLength(24);
    expect(tiles()[0]!.textContent).toBe("spell 0");
    expect(document.querySelector('[data-testid="result-count"]')?.textContent).toBe("53");
    expect(grid.getAttribute("aria-busy")).toBe("false");
  });
});
