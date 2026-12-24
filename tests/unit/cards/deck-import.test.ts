import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  deckFileName,
  formatDeckText,
  getCardCatalog,
  previewDeckImport,
  STARTER_DECKS,
  type DeckList,
} from "@/lib/sim/cards";
import { UNSCRIPTED_CARD, unsupportedCatalogCard } from "./fixtures/unsupported-card";

const annie = STARTER_DECKS[0]!;

const sorted = (entries: DeckList["mainDeck"]) =>
  [...entries].sort((a, b) => a.name.localeCompare(b.name));

describe("previewDeckImport cards (#734)", () => {
  it("lists every recognized card by section with name, count and art", () => {
    const { cards } = previewDeckImport(formatDeckText(annie));
    expect(cards.map((s) => s.id)).toEqual([
      "legend",
      "champion",
      "mainDeck",
      "runes",
      "battlefields",
    ]);
    const byId = Object.fromEntries(cards.map((s) => [s.id, s]));
    expect(byId.legend!.rows).toEqual([
      expect.objectContaining({ name: annie.legend, count: 1, state: "recognized" }),
    ]);
    expect(byId.champion!.rows[0]).toMatchObject({ name: annie.champion, count: 1 });
    expect(byId.mainDeck!.rows.map((r) => [r.name, r.count])).toEqual(
      annie.mainDeck.map((e) => [e.name, e.count]),
    );
    expect(byId.runes!.rows.map((r) => r.count).reduce((a, b) => a + b, 0)).toBe(12);
    expect(byId.battlefields!.rows).toHaveLength(3);
    const first = byId.mainDeck!.rows[0]!;
    expect(first.imageUrl === null || first.imageUrl.startsWith("https://")).toBe(true);
    expect(byId.battlefields!.rows.every((r) => r.landscape)).toBe(true);
    expect(byId.mainDeck!.rows.every((r) => !r.landscape)).toBe(true);
  });

  it("includes a sideboard section in list order and counts it separately (#885)", () => {
    const text = readFileSync(
      "tests/unit/cards/fixtures/deck-text/vex-gloomist-rune-pool.txt",
      "utf8",
    );
    const { cards, counts, issues, warnings, list } = previewDeckImport(text);
    expect(cards.map((s) => s.id)).toEqual([
      "legend",
      "champion",
      "mainDeck",
      "runes",
      "battlefields",
      "sideboard",
    ]);
    const sideboard = cards.find((s) => s.id === "sideboard")!;
    expect(sideboard.label).toBe("Sideboard");
    expect(sideboard.rows.map((r) => [r.name, r.count])).toEqual([
      ["Decree of Focus", 2],
      ["An Offer You Can't Refuse", 2],
      ["Rebuke", 1],
      ["Abandon", 1],
      ["Baron Nashor", 1],
      ["Vilemaw", 1],
      ["Akali - Silent", 1],
      ["Hush", 1],
    ]);
    expect(sideboard.rows.every((r) => r.state === "recognized" && !r.landscape)).toBe(true);
    expect(counts).toEqual({ main: 40, runes: 12, battlefields: 3, sideboard: 10 });
    expect(issues).toEqual([]);
    expect(warnings).toEqual([]);
    expect(list.sideboard).toHaveLength(8);
  });

  it("omits the sideboard section when the list has none (#885)", () => {
    const { cards } = previewDeckImport(formatDeckText(annie));
    expect(cards.some((s) => s.id === "sideboard")).toBe(false);
  });

  it("shows the matched canonical name for a loose line", () => {
    const text = formatDeckText(annie).replace(annie.legend, annie.legend.toUpperCase());
    const { cards } = previewDeckImport(text);
    expect(cards[0]!.rows[0]!.name).toBe(annie.legend);
  });

  it("flags unknown and ambiguous lines as unrecognized rows with the line number", () => {
    const text = `${formatDeckText(annie)}\n2 Incinerat0r\n`;
    const preview = previewDeckImport(text);
    const bad = preview.unrecognized;
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatchObject({ text: "2 Incinerat0r", reason: "unknown" });
    expect(bad[0]!.line).toBeGreaterThan(1);
    expect(bad[0]!.message).toContain("is not a card in the catalog");
  });

  it("shows nothing for an empty text", () => {
    const preview = previewDeckImport("   ");
    expect(preview.cards).toEqual([]);
    expect(preview.unrecognized).toEqual([]);
  });
});

describe("previewDeckImport", () => {
  it("separates skipped lines from list-wide notes so the counts match (#714)", () => {
    const preview = previewDeckImport("hello world\n3 Nonexistent Card\n2 Incinerate\nLegend: Foo");
    expect(preview.lineWarnings.map((w) => w.line)).toEqual([1, 2, 4]);
    expect(preview.lineWarnings.every((w) => w.message.startsWith(`Line ${w.line}:`))).toBe(true);
    expect(preview.listNotes.map((w) => w.line)).toEqual([null, null]);
    expect(preview.warnings).toHaveLength(5);
  });

  it("reads a starter list into a legal deck with the same cards", () => {
    const preview = previewDeckImport(formatDeckText(annie));
    expect(preview.warnings).toEqual([]);
    expect(preview.ready).toBe(true);
    expect(preview.issues).toEqual([]);
    expect(preview.list.legend).toBe(annie.legend);
    expect(preview.list.champion).toBe(annie.champion);
    expect(sorted(preview.list.mainDeck)).toEqual(sorted(annie.mainDeck));
    expect(sorted(preview.list.runes)).toEqual(sorted(annie.runes));
    expect(preview.list.battlefields).toEqual(annie.battlefields);
    expect(preview.counts).toEqual({ main: 41, runes: 12, battlefields: 3, sideboard: 0 });
    expect(preview.unsupported).toEqual([]);
  });

  it("lists cards without a rules script but keeps the list importable", () => {
    const lines = formatDeckText(annie).split("\n");
    const at = lines.indexOf("Main Deck:") + 1;
    lines.splice(at, 0, `2 ${UNSCRIPTED_CARD}`);
    const preview = previewDeckImport(lines.join("\n"), [
      ...getCardCatalog(),
      unsupportedCatalogCard(),
    ]);
    expect(preview.unsupported).toEqual([{ name: UNSCRIPTED_CARD, count: 2 }]);
    expect(preview.ready).toBe(true);
    expect(preview.issues).toEqual([]);
    expect(preview.warnings).toEqual([]);
  });

  it("suggests a close name for an unknown card and still allows a draft save", () => {
    const preview = previewDeckImport(
      "Legend:\n1 Annie, Dark Child\nChampion:\n1 Annie, Fiery\nMainDeck:\n3 Incinerat0r",
    );
    expect(preview.ready).toBe(true);
    expect(preview.issues.length).toBeGreaterThan(0);
    expect(preview.warnings).toHaveLength(1);
    expect(preview.warnings[0]!.message).toContain('Did you mean "Incinerate"?');
    expect(preview.list.mainDeck).toEqual([]);
  });

  it("keeps a bad line as a warning with its number and imports the rest", () => {
    const lines = formatDeckText(annie).split("\n");
    const at = lines.indexOf("Main Deck:") + 1;
    lines.splice(at, 0, "2 Definitely Not A Card");
    const preview = previewDeckImport(lines.join("\n"));
    expect(preview.warnings).toHaveLength(1);
    expect(preview.warnings[0]!.line).toBe(at + 1);
    expect(preview.warnings[0]!.message).toContain(`Line ${at + 1}`);
    expect(preview.ready).toBe(true);
    expect(preview.issues).toEqual([]);
    expect(preview.counts.main).toBe(41);
  });

  it("reports legality issues of an incomplete list", () => {
    const preview = previewDeckImport(
      `Legend:\n1 ${annie.legend}\n\nChampion:\n1 ${annie.champion}\n`,
    );
    expect(preview.ready).toBe(true);
    expect(preview.issues.length).toBeGreaterThan(0);
  });

  it("is not ready without a Legend and a Chosen Champion, and has no issues to list", () => {
    const preview = previewDeckImport("3 Incinerate\n");
    expect(preview.ready).toBe(false);
    expect(preview.issues).toEqual([]);
  });

  it("treats an empty text as nothing to preview", () => {
    const preview = previewDeckImport("   \n");
    expect(preview.empty).toBe(true);
    expect(preview.ready).toBe(false);
  });
});

describe("deckFileName", () => {
  it("makes a safe .txt name from the deck name", () => {
    expect(deckFileName("Annie – Dark Child")).toBe("annie-dark-child.txt");
    expect(deckFileName("  ../Weird/Name?! ")).toBe("weird-name.txt");
  });

  it("falls back when the name has no letters or digits", () => {
    expect(deckFileName("")).toBe("deck.txt");
    expect(deckFileName("—")).toBe("deck.txt");
  });
});
