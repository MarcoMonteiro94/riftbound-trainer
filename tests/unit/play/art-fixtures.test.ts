import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getCardCatalog, STARTER_DECKS } from "@/lib/sim/cards";
import {
  ART_DIR,
  artFileName,
  DECKS_DIR,
  loadDeck,
  type DeckFile,
} from "../../../scripts/play/driver";

function deckCardNames(deck: DeckFile): string[] {
  return [
    deck.legend,
    deck.champion,
    ...deck.mainDeck.map((entry) => entry.name),
    ...deck.runes.map((entry) => entry.name),
    ...deck.battlefields,
  ];
}

describe("real-play card art fixtures (#842)", () => {
  it("every card in every starter and meta deck has a catalog imageUrl and a local art file", () => {
    const catalog = getCardCatalog();
    const byName = new Map(catalog.map((card) => [card.name, card]));
    const metaDecks = fs
      .readdirSync(DECKS_DIR)
      .filter((file) => file.endsWith(".json"))
      .map((file) => loadDeck(file.slice(0, -".json".length)));
    const starterDecks: DeckFile[] = STARTER_DECKS.map((deck) => ({
      legend: deck.legend,
      champion: deck.champion,
      mainDeck: deck.mainDeck,
      runes: deck.runes,
      battlefields: deck.battlefields,
    }));
    const decks = [...metaDecks, ...starterDecks];
    expect(decks.length).toBeGreaterThan(0);

    const names = new Set(decks.flatMap(deckCardNames));
    const problems: string[] = [];
    for (const name of [...names].sort()) {
      const card = byName.get(name);
      if (card === undefined) {
        problems.push(`${name}: not in catalog`);
        continue;
      }
      if (!card.imageUrl) {
        problems.push(`${name}: catalog has no imageUrl`);
        continue;
      }
      const file = path.join(ART_DIR, artFileName(card.imageUrl));
      if (!fs.existsSync(file)) problems.push(`${name}: missing ${path.basename(file)}`);
    }
    expect(problems).toEqual([]);
  });

  it("every catalog token print with source art has a local art file", () => {
    const tokens = getCardCatalog().filter((card) => card.supertype === "token" && card.imageUrl);
    expect(tokens.length).toBeGreaterThan(0);
    const missing = tokens
      .map((card) => ({ name: card.name, file: path.join(ART_DIR, artFileName(card.imageUrl!)) }))
      .filter(({ file }) => !fs.existsSync(file))
      .map(({ name }) => name);
    expect(missing).toEqual([]);
  });
});
