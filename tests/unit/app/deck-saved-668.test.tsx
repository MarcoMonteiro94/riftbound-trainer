// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  catalogCardsByNames,
  deckCatalogPage,
  getCardCatalog,
  parseDeckCatalogQuery,
  STARTER_DECKS,
  toCatalogIndex,
  type DeckList,
} from "@/lib/sim/cards";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const updateDeckAction = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/app/decks/actions", () => ({
  createDeckAction: vi.fn(),
  updateDeckAction: (input: unknown) => updateDeckAction(input),
  deleteDeckAction: vi.fn(),
}));

const { DeckEditor } = await import("@/app/decks/deck-editor");

const annie = STARTER_DECKS[0]!;
const catalog = getCardCatalog();
const index = toCatalogIndex(catalog);
const originalFetch = globalThis.fetch;
const list: DeckList = {
  ...annie,
  mainDeck: annie.mainDeck.filter((e) => e.name !== annie.champion),
};
const deck = {
  id: "deck-1",
  name: "My Annie",
  legend: annie.legend,
  champion: annie.champion,
  format: "standard" as const,
  isLegal: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  list,
};

let container: HTMLDivElement;
let root: Root;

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
  window.localStorage.clear();
  updateDeckAction.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  act(() => root.unmount());
  container.remove();
});

const byId = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const nameInput = () =>
  container.querySelector('input[placeholder="Name your deck"]') as HTMLInputElement;
function type(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("deck saved confirmation (#668)", () => {
  it("opens after a create with a visible status and Save changes disabled", () => {
    act(() => root.render(<DeckEditor initial={deck} catalog={index} justCreated />));
    const status = byId("save-status")!;
    expect(status.getAttribute("role")).toBe("status");
    expect(status.textContent).toBe("Saved as a legal deck.");
    expect(byId("save-button")?.getAttribute("aria-disabled")).toBe("true");
  });

  it("enables Save changes on an edit and disables it again, with the status, after saving", async () => {
    updateDeckAction.mockResolvedValue({
      ok: true,
      value: { deck: { ...deck, name: "My Annie 2" } },
    });
    act(() => root.render(<DeckEditor initial={deck} catalog={index} />));
    expect(byId("save-button")?.getAttribute("aria-disabled")).toBe("true");
    expect(byId("save-status")?.textContent).toBe("");

    type(nameInput(), "My Annie 2");
    expect(byId("save-button")?.getAttribute("aria-disabled")).toBe("false");

    await act(async () => {
      byId("save-button")!.click();
    });
    expect(updateDeckAction).toHaveBeenCalledOnce();
    expect(byId("save-status")?.getAttribute("role")).toBe("status");
    expect(byId("save-status")?.textContent).toBe("Saved as a legal deck.");
    expect(byId("save-button")?.getAttribute("aria-disabled")).toBe("true");

    type(nameInput(), "My Annie 3");
    expect(byId("save-button")?.getAttribute("aria-disabled")).toBe("false");
    expect(byId("save-status")?.textContent).toBe("Unsaved changes.");
  });

  it("does not submit when the disabled Save changes is clicked", async () => {
    act(() => root.render(<DeckEditor initial={deck} catalog={index} />));
    await act(async () => {
      byId("save-button")!.click();
    });
    expect(updateDeckAction).not.toHaveBeenCalled();
  });
});

describe("one support term across the UI (#668)", () => {
  const OLD_TERMS = [
    "Playable in trainer",
    "Full support",
    "No full support",
    "Full rules support",
    "lack full rules support",
  ];
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) return files(path);
      return /\.(tsx?|css)$/.test(path) ? [path] : [];
    });
  }

  it("no UI source uses the old support names", () => {
    for (const file of [...files("src/app"), ...files("src/components")]) {
      const text = readFileSync(file, "utf8");
      for (const term of OLD_TERMS) expect(text, `${file}: ${term}`).not.toContain(term);
    }
  });
});
