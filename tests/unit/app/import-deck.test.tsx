// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatDeckText,
  formatPiltoverArchiveText,
  getCardCatalog,
  STARTER_DECKS,
} from "@/lib/sim/cards";
import { readLocalDecks } from "@/app/decks/local-deck";
import { UNSCRIPTED_CARD, unsupportedCatalogCard } from "../cards/fixtures/unsupported-card";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const push = vi.fn();
const createDeckAction = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock("@/app/decks/actions", () => ({
  createDeckAction: (input: unknown) => createDeckAction(input),
  updateDeckAction: vi.fn(),
  deleteDeckAction: vi.fn(),
}));

const { ImportDeck } = await import("@/app/decks/import-deck");
const { DeckExport } = await import("@/app/decks/deck-export");

let root: Root | null = null;
let host: HTMLElement;

function render(ui: ReactElement) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
}

const byId = (id: string) => host.querySelector(`[data-testid="${id}"]`) as HTMLElement;
const button = (name: string) =>
  [...host.querySelectorAll("button")].find((b) => b.textContent === name) as HTMLButtonElement;

/** React tracks the value setter, so a plain `.value =` would not fire onChange. */
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const paste = (text: string) => type(byId("import-text") as HTMLTextAreaElement, text);
const nameDeck = (name: string) =>
  type(host.querySelector('input[placeholder="Name your deck"]') as HTMLInputElement, name);
const click = (el: HTMLElement) => act(async () => el.click());

const annie = STARTER_DECKS[0]!;

beforeEach(() => {
  push.mockReset();
  createDeckAction.mockReset();
  window.localStorage.clear();
});
afterEach(() => {
  act(() => root?.unmount());
  host.remove();
  root = null;
});

describe("ImportDeck", () => {
  it("starts empty and cannot save", () => {
    render(<ImportDeck catalog={getCardCatalog()} />);
    expect(host.querySelector(`[data-testid="import-empty"]`)).not.toBeNull();
    expect(button("Save deck").getAttribute("aria-disabled")).toBe("true");
  });

  it("puts the deck name and Save action before the list box and preview (#1040)", () => {
    render(<ImportDeck catalog={getCardCatalog()} />);
    const name = host.querySelector('input[placeholder="Name your deck"]') as HTMLInputElement;
    const save = button("Save deck");
    const textarea = byId("import-text");
    const preview = byId("import-preview");
    const follows = (before: Node, after: Node) =>
      Boolean(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(name, textarea)).toBe(true);
    expect(follows(save, textarea)).toBe(true);
    expect(follows(name, preview)).toBe(true);
    expect(preview.contains(name)).toBe(false);
    expect(preview.contains(save)).toBe(false);
    const back = [...host.querySelectorAll("a")].find((a) => a.getAttribute("href") === "/decks");
    expect(back).toBeTruthy();
    expect(follows(back!, textarea)).toBe(true);
    expect(byId("import-save").contains(name)).toBe(true);
    expect(byId("import-save").contains(save)).toBe(true);
  });

  it("keeps the name hint next to the action until the list is ready and named", () => {
    render(<ImportDeck catalog={getCardCatalog()} />);
    const name = host.querySelector('input[placeholder="Name your deck"]') as HTMLInputElement;
    expect(byId("import-save-hint").textContent).toBe("Paste a list to import it.");
    expect(name.getAttribute("aria-describedby")).toBe("import-save-hint");
    paste(formatDeckText(annie));
    expect(byId("import-save-hint").textContent).toBe("Name the deck to save.");
    expect(button("Save deck").getAttribute("aria-disabled")).toBe("true");
    nameDeck("Mine");
    expect(byId("import-save-hint")).toBeNull();
    expect(button("Save deck").getAttribute("aria-disabled")).toBe("false");
  });

  it("shows a legal preview for a starter list", () => {
    render(<ImportDeck catalog={getCardCatalog()} />);
    paste(formatDeckText(annie));
    expect(byId("import-status").textContent).toBe("Legal deck");
    expect(byId("import-legend").textContent).toBe(annie.legend);
    expect(byId("import-warnings")).toBeNull();
  });

  it("lists a bad line with its number and still saves the rest", async () => {
    createDeckAction.mockResolvedValue({ ok: true, value: { deck: { id: "abc" }, issues: [] } });
    render(<ImportDeck catalog={getCardCatalog()} />);
    const lines = formatDeckText(annie).split("\n");
    const at = lines.indexOf("Main Deck:") + 1;
    lines.splice(at, 0, "2 Definitely Not A Card");
    paste(lines.join("\n"));
    const warnings = byId("import-warnings");
    expect(warnings.textContent).toContain(`Line ${at + 1}`);
    expect(byId("import-status").textContent).toBe("Legal deck");

    nameDeck("Mine");
    await click(button("Save deck"));
    expect(push).toHaveBeenCalledWith("/decks/abc?saved=1");
    const sent = createDeckAction.mock.calls[0]![0] as { name: string; list: { legend: string } };
    expect(sent.name).toBe("Mine");
    expect(sent.list.legend).toBe(annie.legend);
  });

  it("lists unsupported cards in the preview without blocking a draft save", async () => {
    render(<ImportDeck catalog={[...getCardCatalog(), unsupportedCatalogCard()]} />);
    const lines = formatDeckText(annie).split("\n");
    const at = lines.indexOf("Main Deck:") + 1;
    lines.splice(at, 0, `1 ${UNSCRIPTED_CARD}`);
    paste(lines.join("\n"));
    expect(byId("import-status").textContent).toBe("Legal deck");
    expect(byId("import-unsupported").textContent).toContain(UNSCRIPTED_CARD);
    expect(byId("import-unsupported-summary").textContent).toContain("no rules script");
    expect(byId("import-warnings")).toBeNull();

    createDeckAction.mockResolvedValue({ ok: true, value: { deck: { id: "abc" }, issues: [] } });
    nameDeck("Mine");
    await click(button("Save deck"));
    expect(push).toHaveBeenCalledWith("/decks/abc?saved=1");
  });

  it("shows the legality issues of an incomplete list and saves it as a draft", () => {
    render(<ImportDeck catalog={getCardCatalog()} />);
    paste(`Legend:\n1 ${annie.legend}\n\nChampion:\n1 ${annie.champion}\n`);
    expect(byId("import-status").textContent).toMatch(/^Draft · \d+ issues?$/);
    expect(byId("import-issues").children.length).toBeGreaterThan(0);
  });

  it("reads a pasted Piltover Archive list and saves an incomplete one as a draft", () => {
    createDeckAction.mockResolvedValue({
      ok: true,
      value: { deck: { id: "abc" }, issues: [{ code: "min-size", message: "minimum is 40" }] },
    });
    render(<ImportDeck catalog={getCardCatalog()} />);
    paste(
      "Legend:\n1 Annie, Dark Child\n\nChampion:\n1 Annie, Fiery\n\nMainDeck:\n3 Incinerat0r\n",
    );
    expect(byId("import-legend").textContent).toBe(annie.legend);
    expect(byId("import-champion").textContent).toBe(annie.champion);
    expect(byId("import-warnings").textContent).toContain('Did you mean "Incinerate"?');
    expect(byId("import-status").textContent).toMatch(/^Draft · \d+ issues?$/);
  });

  it("reports a save error and stays on the page", async () => {
    createDeckAction.mockResolvedValue({ ok: false, code: "invalid", error: "Invalid deck data." });
    render(<ImportDeck catalog={getCardCatalog()} />);
    paste(formatDeckText(annie));
    nameDeck("Mine");
    await click(button("Save deck"));
    expect(byId("import-error").textContent).toContain("Invalid deck data.");
    expect(push).not.toHaveBeenCalled();
  });

  it("saves the local draft in one click when the database is unavailable (#759)", async () => {
    createDeckAction.mockResolvedValue({
      ok: false,
      code: "unavailable",
      error:
        "Saved decks are unavailable — the local database isn't connected. Built-in starters still work.",
    });
    render(<ImportDeck catalog={getCardCatalog()} />);
    paste(formatDeckText(annie));
    nameDeck("Offline Annie");
    await click(button("Save deck"));
    expect(host.textContent).not.toContain("Save draft locally");
    const drafts = readLocalDecks();
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ name: "Offline Annie", isLegal: true });
    expect(push).toHaveBeenCalledWith(`/decks/local/${drafts[0]!.id}?saved=1`);
  });
});

describe("DeckExport", () => {
  it("copies the list text to the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<DeckExport name="Annie" list={annie} />);
    await click(button("Copy list"));
    expect(byId("export-status").textContent).toBe("List copied.");
    expect(writeText).toHaveBeenCalledWith(formatDeckText(annie));
  });

  it("copies the list for the Piltover Archive", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<DeckExport name="Annie" list={annie} />);
    await click(button("Copy for Piltover Archive"));
    expect(byId("export-status").textContent).toBe("Piltover Archive list copied.");
    expect(writeText).toHaveBeenCalledWith(formatPiltoverArchiveText(annie));
  });

  it("says so when the clipboard is blocked", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    render(<DeckExport name="Annie" list={annie} />);
    await click(button("Copy list"));
    expect(byId("export-status").textContent).toContain("Couldn't copy");
  });

  it("is disabled until the deck has a Legend", () => {
    render(<DeckExport name="" list={{ ...annie, legend: "", champion: "" }} />);
    expect(button("Copy for Piltover Archive").getAttribute("aria-disabled")).toBe("true");
    expect(button("Download .txt").getAttribute("aria-disabled")).toBe("true");
  });
});
