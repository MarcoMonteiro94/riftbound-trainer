/**
 * Catálogo versionado dos decks competitivos de torneio (#1231), separado de
 * `STARTER_DECKS` (os starters continuam sendo a porta de entrada, o login, o
 * online e o tutorial). Cada deck guarda evento, data, colocação, jogadores e
 * URL da fonte e o sideboard (até 10 cartas, #1486). O primeiro jogo de uma
 * partida continua usando só o Main Deck de 40 (com o Chosen Champion), 12
 * runas e 3 battlefields; o sideboard entra nas trocas entre jogos.
 *
 * Ordem da lista: Las Vegas Regional Championship 2026 (11–13/12/2026, 373
 * jogadores) por colocação e depois Qingdao Regional Open 2026 (5–6/12/2026,
 * 1.240 jogadores). `docs/tournament-decks.md` explica como atualizar.
 */

import type { CardDefinition, CardDefinitionMap, DeckConfig } from "@/lib/sim/engine";
import { CardCatalogError, cardIdOf, toCardDefinition } from "../to-card-definition";
import { findCatalogCard } from "../catalog";
import { withTokenDefinitions } from "../tokens";
import type { DeckList, DeckListEntry } from "../deck-list";

export type TournamentDeckEntry = DeckListEntry;

export interface TournamentDeck extends DeckList {
  /** Slug estável usado em `/practice?p1=`/`p2=` e no catálogo offline. */
  readonly id: string;
  /** Nome que o jogador vê (mesmo padrão dos starters: "Legend – Champion"). */
  readonly name: string;
  /** Evento de origem (torneio e ano). */
  readonly event: string;
  /** Primeiro dia do evento, ISO `YYYY-MM-DD`. */
  readonly date: string;
  /** Último dia do evento, quando passa de um dia. */
  readonly endDate?: string;
  /** Colocação final (1 = campeão). */
  readonly placement: number;
  /** Jogadores no evento. */
  readonly players: number;
  /** Página da lista original. */
  readonly sourceUrl: string;
}

const LAS_VEGAS = {
  event: "Las Vegas Regional Championship 2026",
  date: "2026-12-11",
  endDate: "2026-12-13",
  players: 373,
} as const;

const QINGDAO = {
  event: "Qingdao Regional Open 2026",
  date: "2026-12-05",
  endDate: "2026-12-06",
  players: 1240,
} as const;

export const TOURNAMENT_DECKS: readonly TournamentDeck[] = [
  {
    id: "kennen-heart-of-the-tempest",
    name: "Kennen – Heart of the Tempest",
    ...LAS_VEGAS,
    placement: 1,
    sourceUrl: "https://riftwatch.gg/decks/rc-las-vegas-2026-asc-a-turtle/",
    legend: "Kennen - Heart of the Tempest",
    champion: "Kennen - Keeper of Balance",
    mainDeck: [
      { name: "Traveling Merchant", count: 3 },
      { name: "Tideturner", count: 3 },
      { name: "Bedeviling Stranger", count: 1 },
      { name: "Carrion Dredger", count: 3 },
      { name: "Hunting Dog", count: 3 },
      { name: "Vex - Apathetic", count: 1 },
      { name: "Illaoi - Prophet of the Great Kraken", count: 3 },
      { name: "Soulgorger", count: 1 },
      { name: "Baron Nashor", count: 3 },
      { name: "Gust", count: 1 },
      { name: "Lightning Rush", count: 3 },
      { name: "Rebuke", count: 2 },
      { name: "Ride The Wind", count: 2 },
      { name: "Switcheroo", count: 2 },
      { name: "Up from the Deep", count: 3 },
      { name: "The Harrowing", count: 3 },
      { name: "Edge of Night", count: 2 },
    ],
    runes: [{ name: "Chaos Rune", count: 12 }],
    battlefields: ["Zaun Warrens", "Ruined Monastery", "Minefield"],
    sideboard: [
      { name: "Ezreal - Prodigy", count: 1 },
      { name: "Kha'Zix - Mutating Horror", count: 1 },
      { name: "Vex - Apathetic", count: 1 },
      { name: "Soulgorger", count: 2 },
      { name: "Gust", count: 1 },
      { name: "Abandon", count: 1 },
      { name: "An Offer You Can't Refuse", count: 3 },
    ],
  },
  {
    id: "sett-the-boss",
    name: "Sett – The Boss",
    ...LAS_VEGAS,
    placement: 2,
    sourceUrl: "https://riftwatch.gg/decks/rc-las-vegas-2026-argan/",
    legend: "Sett - The Boss",
    champion: "Sett - Kingpin",
    mainDeck: [
      { name: "Rengar - Trophy Hunter", count: 2 },
      { name: "Kayle - Justified", count: 2 },
      { name: "Fiora - Victorious", count: 3 },
      { name: "Irresistible Faefolk", count: 3 },
      { name: "Nidalee - Cat Form", count: 1 },
      { name: "Vi - Peacekeeper", count: 2 },
      { name: "Trifarian Captain", count: 3 },
      { name: "Ruin Runner", count: 2 },
      { name: "First Mate", count: 3 },
      { name: "Pit Rookie", count: 3 },
      { name: "Kinkou Initiate", count: 1 },
      { name: "Showstopper", count: 3 },
      { name: "Rampage", count: 2 },
      { name: "Call to Glory", count: 3 },
      { name: "Punch First", count: 3 },
      { name: "Pillaged Armory", count: 3 },
    ],
    runes: [
      { name: "Body Rune", count: 6 },
      { name: "Order Rune", count: 6 },
    ],
    battlefields: ["Monastery of Hirana", "Amateur Recital", "Valley of Idols"],
    sideboard: [
      { name: "Mordekaiser - Dominating", count: 1 },
      { name: "Vi - Peacekeeper", count: 1 },
      { name: "Stalwart Goatherd", count: 2 },
      { name: "Decree of Strength", count: 3 },
      { name: "Repulse", count: 2 },
      { name: "Rampage", count: 1 },
    ],
  },
  {
    id: "reksai-void-burrower",
    name: "Rek'sai – Void Burrower",
    ...LAS_VEGAS,
    placement: 3,
    sourceUrl: "https://riftwatch.gg/decks/rc-las-vegas-2026-dss-ddragon999/",
    legend: "Rek'sai - Void Burrower",
    champion: "Rek'Sai - Breacher",
    mainDeck: [
      { name: "Lingering Animus", count: 1 },
      { name: "Inferna", count: 3 },
      { name: "Mischievous Marai", count: 1 },
      { name: "Carrion Dredger", count: 3 },
      { name: "Faithful Manufactor", count: 1 },
      { name: "Bilgewater Tracker", count: 3 },
      { name: "Hunting Dog", count: 3 },
      { name: "Noxus Hopeful", count: 3 },
      { name: "Ferrous Forerunner", count: 1 },
      { name: "Undertitan", count: 3 },
      { name: "Cleave", count: 3 },
      { name: "Blood Rush", count: 1 },
      { name: "Falling Star", count: 3 },
      { name: "Cull the Weak", count: 3 },
      { name: "Hidden Blade", count: 1 },
      { name: "Salvage", count: 1 },
      { name: "Imperial Decree", count: 2 },
      { name: "Concert Poster", count: 3 },
    ],
    runes: [
      { name: "Fury Rune", count: 7 },
      { name: "Order Rune", count: 5 },
    ],
    battlefields: ["The Candlelit Sanctum", "Hunters' Circle", "Forbidding Waste"],
    sideboard: [
      { name: "Pyke - Dockside Butcher", count: 1 },
      { name: "Ferrous Forerunner", count: 2 },
      { name: "Salvage", count: 2 },
      { name: "Against the Odds", count: 1 },
      { name: "Smite", count: 2 },
      { name: "Imperial Decree", count: 1 },
      { name: "Long Sword", count: 1 },
    ],
  },
  {
    id: "azir-emperor-of-the-sands",
    name: "Azir – Emperor of the Sands",
    ...LAS_VEGAS,
    placement: 4,
    sourceUrl: "https://riftwatch.gg/decks/rc-las-vegas-2026-pieisgood15/",
    legend: "Azir - Emperor of the Sands",
    champion: "Azir - Sovereign",
    mainDeck: [
      { name: "Vi - Peacekeeper", count: 1 },
      { name: "Defy", count: 3 },
      { name: "Discipline", count: 3 },
      { name: "Hidden Blade", count: 3 },
      { name: "Battle Preparations", count: 2 },
      { name: "Deathgrip", count: 2 },
      { name: "Guards!", count: 3 },
      { name: "Back Off", count: 2 },
      { name: "Arise!", count: 3 },
      { name: "Doran's Shield", count: 3 },
      { name: "Eye of the Herald", count: 3 },
      { name: "Soul Sword", count: 3 },
      { name: "Brutalizer", count: 3 },
      { name: "Hand Hammer", count: 2 },
      { name: "B.F. Sword", count: 3 },
    ],
    runes: [
      { name: "Calm Rune", count: 7 },
      { name: "Order Rune", count: 5 },
    ],
    battlefields: ["Trifarian War Camp", "Hall of Legends", "Seat of Power"],
    sideboard: [
      { name: "Ashe - Focused", count: 1 },
      { name: "Vi - Peacekeeper", count: 1 },
      { name: "Charm", count: 1 },
      { name: "Hush", count: 1 },
      { name: "Twilight Shroud", count: 1 },
      { name: "Decree of Focus", count: 2 },
      { name: "Salvage", count: 2 },
      { name: "Decree of Unity", count: 1 },
    ],
  },
  {
    id: "nasus-curator-of-the-sands",
    name: "Nasus – Curator of the Sands",
    ...LAS_VEGAS,
    placement: 6,
    sourceUrl: "https://riftwatch.gg/decks/rc-las-vegas-2026-asc-weiseguy/",
    legend: "Nasus - Curator of the Sands",
    champion: "Nasus - Ascended",
    mainDeck: [
      { name: "Steel Paws", count: 3 },
      { name: "Ravenbloom Student", count: 3 },
      { name: "Lonely Poro", count: 3 },
      { name: "Tomb-Raider Barbara", count: 1 },
      { name: "Thousand-Tailed Watcher", count: 3 },
      { name: "The Empyrean", count: 3 },
      { name: "Charm", count: 1 },
      { name: "Defy", count: 3 },
      { name: "Stupefy", count: 3 },
      { name: "Life from Stone", count: 3 },
      { name: "Bellows Breath", count: 3 },
      { name: "Discipline", count: 3 },
      { name: "Temporal Breach", count: 3 },
      { name: "Find Your Center", count: 3 },
      { name: "Time Warp", count: 1 },
    ],
    runes: [
      { name: "Calm Rune", count: 5 },
      { name: "Mind Rune", count: 7 },
    ],
    battlefields: ["Sigil of the Storm", "Rockfall Path", "Frozen Fortress"],
    sideboard: [
      { name: "Tomb-Raider Barbara", count: 2 },
      { name: "Charm", count: 2 },
      { name: "Hush", count: 1 },
      { name: "Twilight Shroud", count: 1 },
      { name: "Crumbling Sands", count: 1 },
      { name: "Decree of Focus", count: 1 },
      { name: "Decree of Insight", count: 1 },
      { name: "Not So Fast", count: 1 },
    ],
  },
  {
    id: "fiora-grand-duelist",
    name: "Fiora – Grand Duelist",
    ...LAS_VEGAS,
    placement: 8,
    sourceUrl: "https://riftwatch.gg/decks/rc-las-vegas-2026-asiptofu/",
    legend: "Fiora - Grand Duelist",
    champion: "Fiora - Victorious",
    mainDeck: [
      { name: "Pit Rookie", count: 2 },
      { name: "Trifarian Captain", count: 3 },
      { name: "First Mate", count: 2 },
      { name: "Kayle - Justified", count: 3 },
      { name: "Akshan - Mischievous", count: 1 },
      { name: "Poppy - Paragon", count: 1 },
      { name: "Rift Herald", count: 3 },
      { name: "Mordekaiser - Dominating", count: 2 },
      { name: "Elder Dragon", count: 2 },
      { name: "Punch First", count: 3 },
      { name: "Repulse", count: 1 },
      { name: "Sacrifice", count: 3 },
      { name: "Riposte", count: 2 },
      { name: "Call to Glory", count: 2 },
      { name: "Rampage", count: 1 },
      { name: "Pillaged Armory", count: 3 },
      { name: "Doran's Blade", count: 1 },
      { name: "Portable Portal", count: 1 },
      { name: "Shepherd's Heirloom", count: 3 },
    ],
    runes: [
      { name: "Body Rune", count: 8 },
      { name: "Order Rune", count: 4 },
    ],
    battlefields: ["Monastery of Hirana", "Sunken Temple", "Risen Altar"],
    sideboard: [
      { name: "Stalwart Goatherd", count: 2 },
      { name: "Elder Dragon", count: 1 },
      { name: "Decree of Strength", count: 2 },
      { name: "Repulse", count: 1 },
      { name: "Sabotage", count: 1 },
      { name: "Salvage", count: 2 },
      { name: "Rampage", count: 1 },
    ],
  },
  {
    id: "irelia-blade-dancer",
    name: "Irelia – Blade Dancer",
    ...LAS_VEGAS,
    placement: 9,
    sourceUrl: "https://riftwatch.gg/decks/rc-las-vegas-2026-lets-see-lol/",
    legend: "Irelia - Blade Dancer",
    champion: "Irelia - Fervent",
    mainDeck: [
      { name: "Tideturner", count: 3 },
      { name: "Scuttle Crab", count: 3 },
      { name: "Reckless Innovator", count: 3 },
      { name: "Vex - Apathetic", count: 1 },
      { name: "Charm", count: 1 },
      { name: "Defy", count: 3 },
      { name: "En Garde", count: 1 },
      { name: "Gust", count: 1 },
      { name: "Hunker Down", count: 2 },
      { name: "Defiant Dance", count: 3 },
      { name: "Twilight Shroud", count: 1 },
      { name: "Meditation", count: 1 },
      { name: "Discipline", count: 3 },
      { name: "Rebuke", count: 1 },
      { name: "Ride The Wind", count: 1 },
      { name: "Battle Preparations", count: 1 },
      { name: "Not So Fast", count: 1 },
      { name: "Switcheroo", count: 1 },
      { name: "Find Your Center", count: 2 },
      { name: "Star-Crossed", count: 1 },
      { name: "Guardian Angel", count: 2 },
      { name: "The Good Stuff", count: 1 },
      { name: "Boots of Swiftness", count: 2 },
    ],
    runes: [
      { name: "Calm Rune", count: 5 },
      { name: "Chaos Rune", count: 7 },
    ],
    battlefields: ["Targon's Peak", "Sunken Temple", "Abandoned Hall"],
    sideboard: [
      { name: "Pyke - Returned", count: 1 },
      { name: "Adaptatron", count: 2 },
      { name: "Vex - Apathetic", count: 1 },
      { name: "Vex - Cheerless", count: 1 },
      { name: "Crumbling Sands", count: 1 },
      { name: "Abandon", count: 1 },
      { name: "Star-Crossed", count: 1 },
      { name: "An Offer You Can't Refuse", count: 1 },
      { name: "Edge of Night", count: 1 },
    ],
  },
  {
    id: "vex-gloomist",
    name: "Vex – Gloomist",
    ...LAS_VEGAS,
    placement: 31,
    sourceUrl: "https://riftwatch.gg/decks/rc-las-vegas-2026-tcr-ch0b1/",
    legend: "Vex - Gloomist",
    champion: "Vex - Apathetic",
    mainDeck: [
      { name: "Steel Paws", count: 3 },
      { name: "Bedeviling Stranger", count: 3 },
      { name: "Evelynn - Entrancing", count: 2 },
      { name: "Scuttle Crab", count: 2 },
      { name: "Orianna - Exquisite", count: 3 },
      { name: "Tornado Warrior", count: 3 },
      { name: "Kharox", count: 1 },
      { name: "Astral Heron", count: 3 },
      { name: "Charm", count: 1 },
      { name: "Defy", count: 3 },
      { name: "Gust", count: 1 },
      { name: "Discipline", count: 2 },
      { name: "Rebuke", count: 1 },
      { name: "Switcheroo", count: 2 },
      { name: "Star-Crossed", count: 2 },
      { name: "Guardian Angel", count: 1 },
      { name: "Boots of Swiftness", count: 3 },
      { name: "Edge of Night", count: 2 },
      { name: "The Good Stuff", count: 1 },
    ],
    runes: [
      { name: "Calm Rune", count: 5 },
      { name: "Chaos Rune", count: 7 },
    ],
    battlefields: ["Bandle Scouts' Academy", "Hunters' Circle", "Startipped Peak"],
    sideboard: [
      { name: "Decree of Focus", count: 1 },
      { name: "Gust", count: 1 },
      { name: "Hush", count: 2 },
      { name: "The Good Stuff", count: 1 },
      { name: "Tomb-Raider Barbara", count: 3 },
      { name: "Kharox", count: 1 },
      { name: "Ocean Drake", count: 1 },
    ],
  },
  {
    id: "diana-scorn-of-the-moon",
    name: "Diana – Scorn of the Moon",
    ...QINGDAO,
    placement: 2,
    sourceUrl: "https://runesandrift.com/qingdao-riftbound-regional-top-8-decklists/",
    legend: "Diana - Scorn of the Moon",
    champion: "Diana - Lunari",
    mainDeck: [
      { name: "Hwei - Brooding Painter", count: 3 },
      { name: "Fizz - Trickster", count: 2 },
      { name: "Tideturner", count: 3 },
      { name: "Ravenbloom Student", count: 3 },
      { name: "Hard Bargain", count: 2 },
      { name: "Flash", count: 2 },
      { name: "Stupefy", count: 3 },
      { name: "Acceptable Losses", count: 2 },
      { name: "Ride The Wind", count: 3 },
      { name: "Moonfall", count: 2 },
      { name: "Star-Crossed", count: 2 },
      { name: "Gust", count: 2 },
      { name: "Retreat", count: 2 },
      { name: "Patched Porobot", count: 3 },
      { name: "Vex - Apathetic", count: 1 },
      { name: "The Empyrean", count: 3 },
      { name: "Siren's Song", count: 1 },
    ],
    runes: [
      { name: "Mind Rune", count: 6 },
      { name: "Chaos Rune", count: 6 },
    ],
    battlefields: ["Sandswept Tomb", "Ripper's Bay", "Abandoned Hall"],
    sideboard: [
      { name: "Abandon", count: 1 },
      { name: "Moonfall", count: 1 },
      { name: "Star-Crossed", count: 1 },
      { name: "Decree of Insight", count: 1 },
      { name: "Acceptable Losses", count: 1 },
      { name: "Vex - Apathetic", count: 1 },
      { name: "Existential Dread", count: 1 },
      { name: "Bellows Breath", count: 1 },
      { name: "Gust", count: 1 },
      { name: "Angler Beast", count: 1 },
    ],
  },
];

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** English ordinal for a placement (1 → "1st", 2 → "2nd", 13 → "13th"). */
export function placementLabel(placement: number): string {
  const mod100 = placement % 100;
  const mod10 = placement % 10;
  if (mod100 >= 11 && mod100 <= 13) return `${placement}th`;
  if (mod10 === 1) return `${placement}st`;
  if (mod10 === 2) return `${placement}nd`;
  if (mod10 === 3) return `${placement}rd`;
  return `${placement}th`;
}

function dateParts(iso: string): { month: string; day: number; year: number } {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day || month < 1 || month > 12) {
    throw new Error(`Invalid event date "${iso}".`);
  }
  return { month: MONTHS[month - 1]!, day, year };
}

/** "Dec 11–13, 2026" (or "Dec 11, 2026" for a one-day event). */
export function tournamentDateLabel(deck: Pick<TournamentDeck, "date" | "endDate">): string {
  const start = dateParts(deck.date);
  if (deck.endDate === undefined || deck.endDate === deck.date) {
    return `${start.month} ${start.day}, ${start.year}`;
  }
  const end = dateParts(deck.endDate);
  if (end.year !== start.year) {
    return `${start.month} ${start.day}, ${start.year} – ${end.month} ${end.day}, ${end.year}`;
  }
  if (end.month !== start.month) {
    return `${start.month} ${start.day} – ${end.month} ${end.day}, ${start.year}`;
  }
  return `${start.month} ${start.day}–${end.day}, ${start.year}`;
}

export function findTournamentDeck(id: string): TournamentDeck | undefined {
  return TOURNAMENT_DECKS.find((deck) => deck.id === id);
}

const expand = (entries: readonly TournamentDeckEntry[]): string[] =>
  entries.flatMap(({ name, count }) => Array.from({ length: count }, () => cardIdOf(name)));

/** The engine's `DeckConfig` for a tournament deck (Chosen Champion kept out of mainDeck). */
export function tournamentDeckConfig(deck: TournamentDeck): DeckConfig {
  return {
    legend: cardIdOf(deck.legend),
    champion: cardIdOf(deck.champion),
    mainDeck: expand(deck.mainDeck),
    runeDeck: expand(deck.runes),
    battlefields: deck.battlefields.map(cardIdOf),
  };
}

/** Every distinct card definition of a tournament deck, plus the token definitions. */
export function tournamentDeckDefinitions(deck: TournamentDeck): CardDefinitionMap {
  const defs: Record<string, CardDefinition> = {};
  const names = [
    deck.legend,
    deck.champion,
    ...deck.mainDeck.map((entry) => entry.name),
    ...(deck.sideboard ?? []).map((entry) => entry.name),
    ...deck.runes.map((entry) => entry.name),
    ...deck.battlefields,
  ];
  for (const name of names) {
    const card = findCatalogCard(name);
    if (card === undefined) throw new CardCatalogError(`"${name}" is not in the catalog`);
    defs[cardIdOf(name)] ??= toCardDefinition(card);
  }
  return withTokenDefinitions(defs);
}
