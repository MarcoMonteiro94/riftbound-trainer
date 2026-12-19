import fs from "node:fs";
import path from "node:path";
import type { DeckFile } from "../../../scripts/play/driver";

/**
 * Decks inline usados pelos E2E de jogo real. Ficam aqui (e não dentro dos specs) para o teste
 * `tests/unit/play/art-fixtures.test.ts` cobrir toda carta de todo deck de E2E.
 * Um `DeckFile` literal em outro arquivo de `tests/e2e/real-play/` quebra esse teste.
 */

// #823: o bot (Viktor, Mind/Order) tem só cartas de custo 4+, então no primeiro turno não gasta
// as runas com carta e a habilidade ativada da Lenda (1 Energy, Exhaust: play a Recruit) é a melhor.
export const VIKTOR_DECK: DeckFile = {
  legend: "Viktor - Herald of the Arcane",
  champion: "Viktor - Innovator",
  mainDeck: [
    { name: "Albus Ferros", count: 3 },
    { name: "Ambessa - Respected and Feared", count: 3 },
    { name: "Applied Researchers", count: 3 },
    { name: "Ashe - Focused", count: 3 },
    { name: "Atakhan", count: 3 },
    { name: "Aurok General", count: 3 },
    { name: "Ava Achiever", count: 3 },
    { name: "B.F. Sword", count: 3 },
    { name: "Blast of Power", count: 3 },
    { name: "Cloud Drake", count: 3 },
    { name: "Commander Ledros", count: 3 },
    { name: "Corina Veraza", count: 3 },
    { name: "Darius - Executioner", count: 3 },
  ],
  runes: [
    { name: "Mind Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Abandoned Hall", "Altar to Unity", "Aspirant's Climb"],
};

// #836: Annie starter com três Gust trocadas por Bewitching Spirit (Fury/Chaos, chaos legal).
export const BEWITCHING_SPIRIT_DECK: DeckFile = {
  legend: "Annie - Dark Child",
  champion: "Annie - Fiery",
  mainDeck: [
    { name: "Annie - Fiery", count: 1 },
    { name: "Annie - Stubborn", count: 2 },
    { name: "Pouty Poro", count: 3 },
    { name: "Mystic Poro", count: 3 },
    { name: "Traveling Merchant", count: 3 },
    { name: "Sneaky Deckhand", count: 3 },
    { name: "Maddened Marauder", count: 3 },
    { name: "Sai Scout", count: 3 },
    { name: "Tibbers", count: 2 },
    { name: "Bewitching Spirit", count: 3 },
    { name: "Incinerate", count: 3 },
    { name: "Flash", count: 2 },
    { name: "Morbid Return", count: 3 },
    { name: "Disintegrate", count: 3 },
    { name: "Firestorm", count: 3 },
  ],
  runes: [
    { name: "Fury Rune", count: 6 },
    { name: "Chaos Rune", count: 6 },
  ],
  battlefields: ["Void Gate", "Windswept Hillock", "Grove of the God-Willow"],
};

// #826: bot Fury/Chaos com Gust (3) e 12 cartas de custo 7+ (nunca pagáveis no 2º turno com 5 runas).
export const GUST_BOT_DECK: DeckFile = {
  legend: "Draven - Glorious Executioner",
  champion: "Draven - Audacious",
  mainDeck: [
    { name: "Gust", count: 3 },
    { name: "Angler Wyrm", count: 3 },
    { name: "Baron Nashor", count: 3 },
    { name: "Beast Below", count: 3 },
    { name: "Downwell", count: 3 },
    { name: "Drakehound Packmaster", count: 3 },
    { name: "Dunebreaker", count: 3 },
    { name: "Eclipse Dragon", count: 3 },
    { name: "Inviolus Vox", count: 3 },
    { name: "Maduli the Gatekeeper", count: 3 },
    { name: "Magma Wurm", count: 3 },
    { name: "Mindsplitter", count: 3 },
    { name: "Ocean Drake", count: 3 },
  ],
  runes: [{ name: "Fury Rune", count: 12 }],
  battlefields: ["Zaun Warrens", "Ruined Monastery", "Minefield"],
};

export const META_DECKS_DIR = path.join(process.cwd(), "tests", "e2e", "real-play", "meta-decks");

export const loadMetaTemplate = (name: string): DeckFile =>
  JSON.parse(fs.readFileSync(path.join(META_DECKS_DIR, `${name}.json`), "utf8")) as DeckFile;
