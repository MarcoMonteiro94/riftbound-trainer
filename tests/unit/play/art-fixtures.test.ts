import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getCardCatalog, STARTER_DECKS } from "@/lib/sim/cards";
import { withMetaCards } from "../../../scripts/play/meta";
import { ART_DIR, artFileName, DECKS_DIR, type DeckFile } from "../../../scripts/play/driver";
import {
  BEWITCHING_SPIRIT_DECK,
  BLOCK_BOT_DECK,
  COMBAT_SPELL_BOT_DECK,
  COMBAT_SPELL_DECK,
  FRIGID_JEWEL_DECK,
  FALLEN_FELINE_BOT_DECK,
  NO_SPELL_DECK,
  GUST_BOT_DECK,
  HUNT_BOT_POROBOT_DECK,
  HUNT_FIORA_DECK,
  HUNT_MIRROR_DECK,
  HUNT_STUN_DECK,
  IDLE_BOT_DECK,
  IVERN_AZIR_BOT_DECK,
  loadMetaTemplate,
  ORIANNA_REPRO_DECK,
  PASSIVE_BOT_DECK,
  RECALL_ATTACHMENT_DECK,
  STUNNED_COMBAT_DECK,
  TOURNAMENT_DECK_FILES,
  UP_FROM_THE_DEEP_DECK,
  VIKTOR_DECK,
} from "../../e2e/real-play/decks";
import { META_TOP_CASES } from "../../e2e/real-play/meta-cases";
import { CUSTOM_FLOWS } from "../../e2e/real-play/meta-flows";

const REAL_PLAY_DIR = path.join(process.cwd(), "tests", "e2e", "real-play");

function deckCardNames(deck: DeckFile): string[] {
  return [
    deck.legend,
    deck.champion,
    ...deck.mainDeck.map((entry) => entry.name),
    ...deck.runes.map((entry) => entry.name),
    ...deck.battlefields,
  ];
}

function jsonDeckFiles(dir: string): DeckFile[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .map((file) => JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as DeckFile);
}

function realPlayDecks(): DeckFile[] {
  const metaCases = META_TOP_CASES.map((testCase) => {
    const template = loadMetaTemplate(testCase.template);
    return withMetaCards(template, testCase.name, testCase.helper, {
      battlefield: testCase.battlefield,
      extra: CUSTOM_FLOWS[testCase.name]?.extra,
    });
  });
  return [
    ...jsonDeckFiles(DECKS_DIR),
    ...TOURNAMENT_DECK_FILES,
    ...metaCases,
    VIKTOR_DECK,
    BEWITCHING_SPIRIT_DECK,
    GUST_BOT_DECK,
    STUNNED_COMBAT_DECK,
    RECALL_ATTACHMENT_DECK,
    ORIANNA_REPRO_DECK,
    PASSIVE_BOT_DECK,
    IDLE_BOT_DECK,
    IVERN_AZIR_BOT_DECK,
    HUNT_MIRROR_DECK,
    HUNT_FIORA_DECK,
    HUNT_STUN_DECK,
    HUNT_BOT_POROBOT_DECK,
    FRIGID_JEWEL_DECK,
    FALLEN_FELINE_BOT_DECK,
    NO_SPELL_DECK,
    COMBAT_SPELL_DECK,
    COMBAT_SPELL_BOT_DECK,
    BLOCK_BOT_DECK,
  ];
}

describe("real-play card art fixtures (#842, #880)", () => {
  it("every card in every real-play E2E deck has a catalog imageUrl and a local art file", () => {
    const catalog = getCardCatalog();
    const byName = new Map(catalog.map((card) => [card.name, card]));
    const starterDecks: DeckFile[] = STARTER_DECKS.map((deck) => ({
      legend: deck.legend,
      champion: deck.champion,
      mainDeck: deck.mainDeck,
      runes: deck.runes,
      battlefields: deck.battlefields,
    }));
    const decks = [...realPlayDecks(), ...starterDecks];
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

  it("real-play specs keep deck lists in decks.ts so this guard covers them", () => {
    const files = fs
      .readdirSync(REAL_PLAY_DIR, { recursive: true })
      .map(String)
      .filter((file) => file.endsWith(".ts") && file !== "decks.ts");
    const inline = files.filter((file) =>
      /:\s*DeckFile\s*=\s*\{/.test(fs.readFileSync(path.join(REAL_PLAY_DIR, file), "utf8")),
    );
    expect(inline).toEqual([]);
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
