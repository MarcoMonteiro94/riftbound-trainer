// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
const { draftKey } = await import("@/app/decks/deck-draft");

const annie = STARTER_DECKS[0]!;
const catalog = getCardCatalog();
const index = toCatalogIndex(catalog);
const originalFetch = globalThis.fetch;
const list: DeckList = {
  ...annie,
  mainDeck: annie.mainDeck.filter((e) => e.name !== annie.champion),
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

function render(ui: React.ReactElement) {
  act(() => root.render(ui));
}
const byId = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const button = (name: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === name) as
    HTMLButtonElement | undefined;
const nameInput = () =>
  container.querySelector('input[placeholder="Name your deck"]') as HTMLInputElement;

function type(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function press(target: EventTarget, key: string, shiftKey = false) {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true }),
    );
  });
}

function savedDeck() {
  return {
    id: "deck-1",
    name: "My Annie",
    legend: annie.legend,
    champion: annie.champion,
    format: "standard",
    isLegal: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    list,
  };
}

describe("DeckEditor draft and guard", () => {
  it("shows unsaved changes only after an edit and autosaves a draft", () => {
    render(<DeckEditor initial={null} catalog={index} />);
    expect(byId("unsaved-indicator")).toBeNull();
    expect(window.localStorage.getItem(draftKey(null))).toBeNull();

    type(nameInput(), "My draft");
    expect(byId("unsaved-indicator")?.textContent).toBe("Unsaved changes");
    expect(byId("save-status")?.textContent).toBe("Unsaved changes.");
    const stored = JSON.parse(window.localStorage.getItem(draftKey(null))!);
    expect(stored.name).toBe("My draft");
  });

  it("offers Restore draft and Discard after a reload, and Restore applies the draft", () => {
    render(<DeckEditor initial={null} catalog={index} />);
    type(nameInput(), "My draft");
    act(() => root.unmount());

    root = createRoot(container);
    render(<DeckEditor initial={null} catalog={index} />);
    expect(nameInput().value).toBe("");
    expect(byId("draft-banner")?.textContent).toContain("Restore draft");
    expect(byId("draft-banner")?.textContent).toContain("Discard");

    act(() => button("Restore draft")!.click());
    expect(nameInput().value).toBe("My draft");
    expect(byId("draft-banner")).toBeNull();
    expect(byId("unsaved-indicator")).not.toBeNull();
  });

  it("Discard drops the stored draft and leaves the editor untouched", () => {
    render(<DeckEditor initial={null} catalog={index} />);
    type(nameInput(), "My draft");
    act(() => root.unmount());

    root = createRoot(container);
    render(<DeckEditor initial={null} catalog={index} />);
    act(() => button("Discard")!.click());
    expect(nameInput().value).toBe("");
    expect(byId("draft-banner")).toBeNull();
    expect(window.localStorage.getItem(draftKey(null))).toBeNull();
  });

  it("saving clears the draft and its banner", async () => {
    const deck = savedDeck();
    updateDeckAction.mockResolvedValue({ ok: true, value: { deck, issues: [] } });
    render(<DeckEditor initial={null} catalog={index} />);
    act(() => {
      const legend = container.querySelector<HTMLSelectElement>('[data-testid="legend-select"]')!;
      legend.value = annie.legend;
      legend.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => {
      const champion = container.querySelector<HTMLSelectElement>(
        '[data-testid="champion-select"]',
      )!;
      champion.value = annie.champion;
      champion.dispatchEvent(new Event("change", { bubbles: true }));
    });
    type(nameInput(), "My Annie");
    expect(window.localStorage.getItem(draftKey(null))).not.toBeNull();
    act(() => root.unmount());

    root = createRoot(container);
    render(<DeckEditor initial={deck} catalog={index} />);
    // The stored "new" draft does not apply to an existing deck.
    expect(byId("draft-banner")).toBeNull();
    type(nameInput(), "My Annie renamed");
    expect(window.localStorage.getItem(draftKey("deck-1"))).not.toBeNull();

    await act(async () => {
      button("Save changes")!.click();
    });
    expect(updateDeckAction).toHaveBeenCalledOnce();
    expect(window.localStorage.getItem(draftKey("deck-1"))).toBeNull();
    expect(byId("draft-banner")).toBeNull();
    expect(byId("unsaved-indicator")).toBeNull();
  });

  it("asks before following an internal link when dirty, as a modal, and Stay keeps the edits", () => {
    render(
      <div>
        <DeckEditor initial={null} catalog={index} />
        <a href="/legacy-cards">Cards</a>
      </div>,
    );
    type(nameInput(), "My draft");
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === "Cards")!;
    link.focus();
    act(() => link.click());
    const dialog = byId("leave-confirm")!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-label")).toBe("Confirm leave deck");
    expect(dialog.textContent).toContain("Discard unsaved changes?");
    expect(document.activeElement?.textContent).toBe("Stay");
    expect(nameInput().closest("[inert]")).not.toBeNull();
    expect(nameInput().closest('[aria-hidden="true"]')).not.toBeNull();

    const leave = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "Leave page",
    ) as HTMLButtonElement;
    const stay = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "Stay",
    ) as HTMLButtonElement;
    act(() => leave.focus());
    press(leave, "Tab");
    expect(document.activeElement).toBe(stay);
    act(() => stay.focus());
    press(stay, "Tab", true);
    expect(document.activeElement).toBe(leave);
    for (let i = 0; i < 4; i += 1) {
      act(() => (document.activeElement as HTMLElement).focus());
      press(document.activeElement!, "Tab");
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    act(() => (document.activeElement as HTMLElement).focus());
    press(document.activeElement!, "Escape");
    expect(byId("leave-confirm")).toBeNull();
    expect(nameInput().value).toBe("My draft");
    expect(document.activeElement).toBe(link);
    expect(nameInput().closest("[inert]")).toBeNull();
    expect(link.closest("[inert]")).toBeNull();

    act(() => link.focus());
    act(() => link.click());
    expect(byId("leave-confirm")).not.toBeNull();
    act(() => {
      document.querySelector<HTMLElement>("[data-inline-confirm-backdrop]")!.click();
    });
    expect(byId("leave-confirm")).toBeNull();
    expect(document.activeElement).toBe(link);

    act(() => link.focus());
    act(() => link.click());
    act(() => button("Stay")!.click());
    expect(byId("leave-confirm")).toBeNull();
    expect(nameInput().value).toBe("My draft");
    expect(document.activeElement).toBe(link);
  });

  it("confirms deck deletion as a modal dialog with trapped focus and returns focus on stay", () => {
    render(<DeckEditor initial={savedDeck()} catalog={index} />);
    const deleteButton = button("Delete deck")!;
    expect(deleteButton).toBeDefined();
    act(() => deleteButton.focus());
    act(() => deleteButton.click());
    const dialog = byId("delete-confirm")!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute("role")).toBe("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-label")).toBe("Confirm deletion");
    expect(dialog.textContent).toContain("Delete this deck for good?");
    expect(document.activeElement?.textContent).toBe("Cancel");
    expect(nameInput().closest("[inert]")).not.toBeNull();
    expect(nameInput().closest('[aria-hidden="true"]')).not.toBeNull();

    const cancel = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "Cancel",
    ) as HTMLButtonElement;
    const confirmDelete = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent === "Confirm delete",
    ) as HTMLButtonElement;
    act(() => confirmDelete.focus());
    press(confirmDelete, "Tab");
    expect(document.activeElement).toBe(cancel);
    act(() => cancel.focus());
    press(cancel, "Tab", true);
    expect(document.activeElement).toBe(confirmDelete);

    press(confirmDelete, "Escape");
    expect(byId("delete-confirm")).toBeNull();
    expect(document.activeElement).toBe(deleteButton);

    act(() => deleteButton.click());
    expect(byId("delete-confirm")).not.toBeNull();
    act(() => {
      document.querySelector<HTMLElement>("[data-inline-confirm-backdrop]")!.click();
    });
    expect(byId("delete-confirm")).toBeNull();
    expect(document.activeElement).toBe(deleteButton);
  });

  it("does not intercept links when there is nothing unsaved", () => {
    render(
      <div>
        <DeckEditor initial={null} catalog={index} />
        <a href="/legacy-cards">Cards</a>
      </div>,
    );
    const link = [...container.querySelectorAll("a")].find((a) => a.textContent === "Cards")!;
    link.addEventListener("click", (event) => event.preventDefault());
    act(() => link.click());
    expect(byId("leave-confirm")).toBeNull();
  });

  it("blocks beforeunload only while dirty", () => {
    render(<DeckEditor initial={null} catalog={index} />);
    const clean = new Event("beforeunload", { cancelable: true });
    act(() => window.dispatchEvent(clean));
    expect(clean.defaultPrevented).toBe(false);

    type(nameInput(), "My draft");
    const dirty = new Event("beforeunload", { cancelable: true });
    act(() => window.dispatchEvent(dirty));
    expect(dirty.defaultPrevented).toBe(true);
  });
});
