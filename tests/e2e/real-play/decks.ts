import {
  TOURNAMENT_DECKS,
  findTournamentDeck,
  type TournamentDeck,
} from "../../../src/lib/sim/cards";
import { loadDeck, type DeckFile } from "../../../scripts/play/driver";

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

// #1407: Annie starter com três Gust trocadas por Piercing Light e só runas Fury (o [Repeat]
// pede 2 Fury). Seed 0 traz a magia e unidades baratas; o bot joga o mesmo deck.
export const PIERCING_LIGHT_DECK: DeckFile = {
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
    { name: "Piercing Light", count: 3 },
    { name: "Incinerate", count: 3 },
    { name: "Flash", count: 2 },
    { name: "Morbid Return", count: 3 },
    { name: "Disintegrate", count: 3 },
    { name: "Firestorm", count: 3 },
  ],
  runes: [{ name: "Fury Rune", count: 12 }],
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

// #1291/#1297: opponent with only Equipment, >=8-cost units and harmless buff spells;
// it cannot remove a unit under test in the early turns.
export const PASSIVE_BOT_DECK: DeckFile = {
  legend: "Volibear - Relentless Storm",
  champion: "Volibear - Furious",
  mainDeck: [
    { name: "Drakehound Packmaster", count: 3 },
    { name: "Eclipse Dragon", count: 3 },
    { name: "Elder Dragon", count: 3 },
    { name: "Inviolus Vox", count: 3 },
    { name: "Magma Wurm", count: 3 },
    { name: "Mountain Drake", count: 3 },
    { name: "Doran's Blade", count: 3 },
    { name: "Jagged Cutlass", count: 3 },
    { name: "Nazuman Ntofo", count: 3 },
    { name: "Pillaged Armory", count: 3 },
    { name: "Portable Portal", count: 3 },
    { name: "Blood Rush", count: 3 },
    { name: "Punch First", count: 3 },
  ],
  runes: [
    { name: "Fury Rune", count: 6 },
    { name: "Body Rune", count: 6 },
  ],
  battlefields: ["Zaun Warrens", "Ruined Monastery", "Minefield"],
};

// #1473: bot que só passa, para o spec chegar à situação que testa sem depender da jogada dele.
// Toda carta pede Power de Order e as runas são só de Body: ele nunca paga nada.
export const IDLE_BOT_DECK: DeckFile = {
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
  mainDeck: [
    { name: "Ashe - Focused", count: 3 },
    { name: "Atakhan", count: 3 },
    { name: "Blast of Power", count: 3 },
    { name: "Commander Ledros", count: 3 },
    { name: "Corina Veraza", count: 3 },
    { name: "Darius - Executioner", count: 3 },
    { name: "Demacian Illuminators", count: 3 },
    { name: "Grand Strategem", count: 3 },
    { name: "Imperial Decree", count: 3 },
    { name: "Rift Herald", count: 3 },
    { name: "Trove Golem", count: 3 },
    { name: "Undertitan", count: 3 },
    { name: "Vengeance", count: 3 },
  ],
  runes: [{ name: "Body Rune", count: 12 }],
  battlefields: ["Zaun Warrens", "Ruined Monastery", "Minefield"],
};

// #822/#1473: o deck Azir com a Legend Ivern. Sem a habilidade do Azir (ficha Sand Soldier com
// [Weaponmaster]), o Equipment do bot vai para as unidades do próprio deck.
export const IVERN_AZIR_BOT_DECK: DeckFile = {
  ...loadDeck("azir"),
  legend: "Ivern - Green Father",
  champion: "Ivern - Friend to All",
};

// #923: Irelia (calm/chaos) with Tideturner (2 Might) and Back Off (3): seed 290 brings both in
// the opening hand; on turn 3 the bot's First Mate (3 Might) holds Sunken Temple.
export const STUNNED_COMBAT_DECK: DeckFile = {
  legend: "Irelia - Blade Dancer",
  champion: "Irelia - Fervent",
  mainDeck: [
    { name: "Tideturner", count: 3 },
    { name: "Scuttle Crab", count: 2 },
    { name: "Reckless Innovator", count: 2 },
    { name: "Vex - Apathetic", count: 1 },
    { name: "Charm", count: 1 },
    { name: "Defy", count: 2 },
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
    { name: "Back Off", count: 3 },
  ],
  runes: [
    { name: "Calm Rune", count: 5 },
    { name: "Chaos Rune", count: 7 },
  ],
  battlefields: ["Targon's Peak", "Sunken Temple", "Abandoned Hall"],
};

/** Os templates do meta (#781/#1231) vêm do catálogo versionado em `src/`, sem listas duplicadas. */
const META_TEMPLATE_IDS: Readonly<Record<string, string>> = {
  "meta-kennen": "kennen-heart-of-the-tempest",
  "meta-sett": "sett-the-boss",
  "meta-reksai": "reksai-void-burrower",
  "meta-azir": "azir-emperor-of-the-sands",
  "meta-nasus": "nasus-curator-of-the-sands",
  "meta-irelia": "irelia-blade-dancer",
  "meta-fiora": "fiora-grand-duelist",
  "meta-diana": "diana-scorn-of-the-moon",
  "meta-vex": "vex-gloomist",
};

export function tournamentDeckFile(deck: TournamentDeck): DeckFile {
  return {
    legend: deck.legend,
    champion: deck.champion,
    mainDeck: deck.mainDeck,
    runes: deck.runes,
    battlefields: deck.battlefields,
  };
}

export const TOURNAMENT_DECK_FILES: readonly DeckFile[] = TOURNAMENT_DECKS.map(tournamentDeckFile);

export const loadMetaTemplate = (name: string): DeckFile => {
  const id = META_TEMPLATE_IDS[name];
  const deck = id === undefined ? undefined : findTournamentDeck(id);
  if (deck === undefined) throw new Error(`Unknown meta deck template "${name}".`);
  return tournamentDeckFile(deck);
};

// #1389: Annie with cheap Poros to conquer a battlefield and Up from the Deep to send one
// Tentacle there and one to the Base.
export const UP_FROM_THE_DEEP_DECK: DeckFile = {
  legend: "Annie - Dark Child",
  champion: "Annie - Fiery",
  mainDeck: [
    { name: "Up from the Deep", count: 3 },
    { name: "Pouty Poro", count: 3 },
    { name: "Mystic Poro", count: 3 },
    { name: "Traveling Merchant", count: 3 },
    { name: "Sneaky Deckhand", count: 3 },
    { name: "Sai Scout", count: 3 },
    { name: "Maddened Marauder", count: 3 },
    { name: "Annie - Stubborn", count: 3 },
    { name: "Tibbers", count: 3 },
    { name: "Gust", count: 3 },
    { name: "Incinerate", count: 3 },
    { name: "Disintegrate", count: 3 },
    { name: "Firestorm", count: 3 },
  ],
  runes: [
    { name: "Chaos Rune", count: 9 },
    { name: "Fury Rune", count: 3 },
  ],
  battlefields: ["Void Gate", "Windswept Hillock", "Grove of the God-Willow"],
};

// #1050: Garen (body/order) with Garen - Rugged (5 Might, Assault 2) and Punch First (+5):
// seed 5 draws both in the opening hand; on turn 6 Garen attacks Bandle Scouts' Academy
// where the bot defends with Vanguard Attendant (5) and Daring Poro (2), so the Combat
// Damage Step asks to assign 12 damage among two enemy units.
export const PUNCH_COMBAT_DECK: DeckFile = {
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
  mainDeck: [
    { name: "Garen - Rugged", count: 3 },
    { name: "Punch First", count: 3 },
    { name: "Daring Poro", count: 3 },
    { name: "First Mate", count: 3 },
    { name: "Faithful Manufactor", count: 3 },
    { name: "Noxian Drummer", count: 3 },
    { name: "Vanguard Sergeant", count: 3 },
    { name: "Dune Drake", count: 3 },
    { name: "Petty Officer", count: 3 },
    { name: "Vanguard Attendant", count: 3 },
    { name: "Confront", count: 3 },
    { name: "Back to Back", count: 3 },
    { name: "Decisive Strike", count: 3 },
  ],
  runes: [
    { name: "Body Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Bandle Scouts' Academy", "Altar to Unity", "Navori Fighting Pit"],
};

// #1050: Garen (body/order) with Blood Rose ×3, Cithria of Cloudfield ×3 and Reluctant
// Leader ×3; seed 300 opens with Blood Rose, two Cithrias and a Reluctant Leader. On turn
// 4 playing First Mate triggers the four permanents plus its own on-play line, so the
// orderItems prompt lists five long triggered abilities at once.
export const ORDER_TRIGGERS_DECK: DeckFile = {
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
  mainDeck: [
    { name: "Blood Rose", count: 3 },
    { name: "Cithria of Cloudfield", count: 3 },
    { name: "Reluctant Leader", count: 3 },
    { name: "Determined Sentry", count: 3 },
    { name: "Daring Poro", count: 3 },
    { name: "First Mate", count: 3 },
    { name: "Faithful Manufactor", count: 3 },
    { name: "Noxian Drummer", count: 3 },
    { name: "Vanguard Sergeant", count: 3 },
    { name: "Dune Drake", count: 3 },
    { name: "Petty Officer", count: 3 },
    { name: "Confront", count: 3 },
    { name: "Back to Back", count: 3 },
  ],
  runes: [
    { name: "Body Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Bandle Scouts' Academy", "Altar to Unity", "Navori Fighting Pit"],
};

// #1137: Irelia (calm/chaos) with Cull (Equip: Chaos, +1 Might), Scuttle Crab (0 Might,
// Deathknell) and Back Off (3, stun). Seed 6 brings Scuttle Crab on turn 1 and Cull, Back
// Off and Boots of Swiftness on turn 5; the bot holds Trifarian War Camp with an exhausted
// Garen - Commander (6 Might). Equipping Cull, stunning Garen and attacking with Scuttle
// Crab ends the Combat with both units alive, so Combat Cleanup step 3d recalls the equipped
// attacker and Cull must come back to the Base with it (718.5.c/459.1).
export const RECALL_ATTACHMENT_DECK: DeckFile = {
  legend: "Irelia - Blade Dancer",
  champion: "Irelia - Fervent",
  mainDeck: [
    { name: "Cull", count: 3 },
    { name: "Scuttle Crab", count: 3 },
    { name: "Reckless Innovator", count: 2 },
    { name: "Charm", count: 1 },
    { name: "Defy", count: 2 },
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
    { name: "Back Off", count: 3 },
  ],
  runes: [
    { name: "Calm Rune", count: 5 },
    { name: "Chaos Rune", count: 7 },
  ],
  battlefields: ["Targon's Peak", "Sunken Temple", "Abandoned Hall"],
};

// #1165/#1166: Orianna - Lady of Clockwork turns Experimental Hexplate (Attached to Steel Paws)
// into a unit gear. Seed 5 hand: Experimental Hexplate, Applied Researchers, Allay Eager Admirer,
// Ahri - Alluring, Steel Paws.
export const ORIANNA_REPRO_DECK: DeckFile = {
  legend: "Orianna - Lady of Clockwork",
  champion: "Orianna - Mechanical Marvel",
  mainDeck: [
    { name: "Experimental Hexplate", count: 3 },
    { name: "Steel Paws", count: 3 },
    { name: "Adaptatron", count: 3 },
    { name: "Affectionate Poro", count: 3 },
    { name: "Ahri - Alluring", count: 3 },
    { name: "Ahri - Confident", count: 3 },
    { name: "Ahri - Inquisitive", count: 3 },
    { name: "Akali - Silent", count: 3 },
    { name: "Allay, Eager Admirer", count: 3 },
    { name: "Alpha Wildclaw", count: 3 },
    { name: "Aphelios - Exalted", count: 3 },
    { name: "Applied Researchers", count: 3 },
    { name: "Apprentice Mage", count: 3 },
  ],
  runes: [
    { name: "Calm Rune", count: 6 },
    { name: "Mind Rune", count: 6 },
  ],
  battlefields: ["Abandoned Hall", "Altar of Blood", "Altar to Unity"],
};

// #1247: LeBlanc - Deceiver (mind/order) with Patched Porobot (unit gear) and Mirror Image.
// Seed 22 brings Patched Porobot to the opening hand and Mirror Image playable on turn 2.
export const HUNT_MIRROR_DECK: DeckFile = {
  legend: "LeBlanc - Deceiver",
  champion: "LeBlanc - Fragmented",
  mainDeck: [
    { name: "Hwei - Brooding Painter", count: 3 },
    { name: "Patched Porobot", count: 3 },
    { name: "Icevale Archer", count: 3 },
    { name: "Ravenbloom Student", count: 3 },
    { name: "Watchful Sentry", count: 3 },
    { name: "Forecaster", count: 3 },
    { name: "Keeper of Masks", count: 3 },
    { name: "Retreat", count: 3 },
    { name: "Stupefy", count: 3 },
    { name: "Smoke Screen", count: 3 },
    { name: "Temporal Breach", count: 3 },
    { name: "Dredge Up", count: 3 },
    { name: "Daring Poro", count: 1 },
    { name: "Mirror Image", count: 3 },
  ],
  runes: [
    { name: "Mind Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Abandoned Hall", "Altar to Unity", "Aspirant's Climb"],
};

// #1248: Viktor (mind/order) with Fiora - Worthy and Call to Glory to make Patched Porobot Mighty.
// Seed 22 opens with Fiora - Worthy and later brings Patched Porobot and Call to Glory.
export const HUNT_FIORA_DECK: DeckFile = {
  legend: "Viktor - Herald of the Arcane",
  champion: "Viktor - Innovator",
  mainDeck: [
    { name: "Hwei - Brooding Painter", count: 3 },
    { name: "Patched Porobot", count: 3 },
    { name: "Icevale Archer", count: 3 },
    { name: "Ravenbloom Student", count: 3 },
    { name: "Watchful Sentry", count: 3 },
    { name: "Forecaster", count: 3 },
    { name: "Keeper of Masks", count: 3 },
    { name: "Retreat", count: 3 },
    { name: "Stupefy", count: 3 },
    { name: "Temporal Breach", count: 3 },
    { name: "Dredge Up", count: 3 },
    { name: "Daring Poro", count: 1 },
    { name: "Fiora - Worthy", count: 3 },
    { name: "Call to Glory", count: 3 },
  ],
  runes: [
    { name: "Mind Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Abandoned Hall", "Altar to Unity", "Aspirant's Climb"],
};

// #1249: Jax (calm/body) with Gangplank - Naval in the deck and Back Off in hand on turn 2.
export const HUNT_STUN_DECK: DeckFile = {
  legend: "Jax - Grandmaster At Arms",
  champion: "Jax - Unrelenting",
  mainDeck: [
    { name: "Soul Sword", count: 3 },
    { name: "Voracious Gromp", count: 3 },
    { name: "Demacian Diplomat", count: 3 },
    { name: "Mountain Drake", count: 3 },
    { name: "Scuttle Crab", count: 3 },
    { name: "Veteran Poro", count: 3 },
    { name: "Royal Entourage", count: 3 },
    { name: "Dune Drake", count: 3 },
    { name: "Jax - Unmatched", count: 3 },
    { name: "Clockwork Keeper", count: 3 },
    { name: "Apprentice Smith", count: 3 },
    { name: "Gangplank - Naval", count: 3 },
    { name: "Back Off", count: 3 },
  ],
  runes: [
    { name: "Calm Rune", count: 6 },
    { name: "Body Rune", count: 6 },
  ],
  battlefields: ["Abandoned Hall", "Altar to Unity", "Aspirant's Climb"],
};

// #1249: bot Viktor whose only cheap card is Patched Porobot, so its turn 1 Base holds one.
export const HUNT_BOT_POROBOT_DECK: DeckFile = {
  legend: "Viktor - Herald of the Arcane",
  champion: "Viktor - Innovator",
  mainDeck: [
    { name: "Patched Porobot", count: 3 },
    { name: "Corina Veraza", count: 3 },
    { name: "Dr. Mundo - Expert", count: 3 },
    { name: "Grand Strategem", count: 3 },
    { name: "Herald of the Emperor", count: 3 },
    { name: "Lux - Illuminated", count: 3 },
    { name: "Moonlight Affliction", count: 3 },
    { name: "Ornn - Forge God", count: 3 },
    { name: "Raucous Anthem", count: 3 },
    { name: "Spectral Centaur", count: 3 },
    { name: "Spirit of the Forge", count: 3 },
    { name: "Sprite Queen", count: 3 },
    { name: "Thousand-Tailed Watcher", count: 3 },
  ],
  runes: [
    { name: "Mind Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Abandoned Hall", "Altar to Unity", "Aspirant's Climb"],
};

// #1374: Viktor (mind/order) with Frigid Jewel, Dredge Up and two cheap units. Seed 50 opens
// with Watchful Sentry, Daring Poro, Dredge Up and Frigid Jewel: turn 1 plays Daring Poro,
// turn 2 plays Watchful Sentry and Frigid Jewel, turn 3's automatic draw is the first of the
// turn (Frigid Jewel must wait), and Dredge Up's draw is the second.
export const FRIGID_JEWEL_DECK: DeckFile = {
  legend: "Viktor - Herald of the Arcane",
  champion: "Viktor - Innovator",
  mainDeck: [
    { name: "Frigid Jewel", count: 3 },
    { name: "Dredge Up", count: 3 },
    { name: "Icevale Archer", count: 3 },
    { name: "Forecaster", count: 3 },
    { name: "Watchful Sentry", count: 3 },
    { name: "Daring Poro", count: 3 },
    { name: "Ravenbloom Student", count: 3 },
    { name: "Patched Porobot", count: 3 },
    { name: "Keeper of Masks", count: 3 },
    { name: "Retreat", count: 3 },
    { name: "Stupefy", count: 3 },
    { name: "Bellows Breath", count: 3 },
    { name: "Smoke Screen", count: 2 },
    { name: "Temporal Breach", count: 2 },
  ],
  runes: [
    { name: "Mind Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Abandoned Hall", "Altar to Unity", "Aspirant's Climb"],
};

// #1372: Garen (body/order) deck with no spells, and the same deck with 3 Fallen Feline for
// the bot. Seed 12: the bot plays Fallen Feline on turn 2 and must answer "name a spell"
// although neither deck has a spell.
export const FALLEN_FELINE_BOT_DECK: DeckFile = {
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
  mainDeck: [
    { name: "Fallen Feline", count: 3 },
    { name: "Daring Poro", count: 3 },
    { name: "Disciple of Shen", count: 3 },
    { name: "Honest Broker", count: 3 },
    { name: "Veteran Poro", count: 3 },
    { name: "Noxian Drummer", count: 3 },
    { name: "Trifarian Captain", count: 3 },
    { name: "Vanguard Sergeant", count: 3 },
    { name: "Kato the Arm", count: 3 },
    { name: "Sacred Shears", count: 3 },
    { name: "Nazuman Ntofo", count: 3 },
    { name: "B.F. Sword", count: 3 },
    { name: "Doran's Blade", count: 3 },
  ],
  runes: [
    { name: "Body Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Altar to Unity", "Navori Fighting Pit", "Trifarian War Camp"],
};

// #1372: opponent without a single spell (the same list minus Fallen Feline).
export const NO_SPELL_DECK: DeckFile = {
  legend: "Garen - Might of Demacia",
  champion: "Garen - Commander",
  mainDeck: [
    { name: "Daring Poro", count: 3 },
    { name: "Disciple of Shen", count: 3 },
    { name: "Honest Broker", count: 3 },
    { name: "Veteran Poro", count: 3 },
    { name: "Noxian Drummer", count: 3 },
    { name: "Trifarian Captain", count: 3 },
    { name: "Vanguard Sergeant", count: 3 },
    { name: "Vanguard Attendant", count: 3 },
    { name: "Kato the Arm", count: 3 },
    { name: "Sacred Shears", count: 3 },
    { name: "Nazuman Ntofo", count: 3 },
    { name: "B.F. Sword", count: 3 },
    { name: "Doran's Blade", count: 3 },
  ],
  runes: [
    { name: "Body Rune", count: 6 },
    { name: "Order Rune", count: 6 },
  ],
  battlefields: ["Altar to Unity", "Navori Fighting Pit", "Trifarian War Camp"],
};

// #1400: o Fiora – Grand Duelist de torneio com 3 Portable Portal e só runas Body.
export const PORTAL_DECK: DeckFile = (() => {
  const fiora = tournamentDeckFile(findTournamentDeck("fiora-grand-duelist")!);
  const counts: Record<string, number> = { "Portable Portal": 3, Repulse: 0, Riposte: 1 };
  return {
    ...fiora,
    mainDeck: fiora.mainDeck
      .map((entry) => ({ ...entry, count: counts[entry.name] ?? entry.count }))
      .filter((entry) => entry.count > 0),
    runes: [{ name: "Body Rune", count: 12 }],
  };
})();

// #1474: Irelia só com runas Calm. O resto das cartas pede Power de Chaos, então o bot só tem
// Clockwork Keeper e En Garde para jogar (e o jogador, Keeper e Playful Phantom).
const UNPAYABLE_WITH_CALM = [
  "Baron Nashor",
  "Beast Below",
  "Downwell",
  "Maduli the Gatekeeper",
  "Mindsplitter",
  "Ocean Drake",
  "Rebuke",
  "Ride The Wind",
  "Soulgorger",
  "Star-Crossed",
  "The Good Stuff",
];

function calmIrelia(cards: readonly string[]): DeckFile {
  return {
    legend: "Irelia - Blade Dancer",
    champion: "Irelia - Fervent",
    mainDeck: [...cards, ...UNPAYABLE_WITH_CALM].map((name) => ({ name, count: 3 })),
    runes: [{ name: "Calm Rune", count: 12 }],
    battlefields: ["Sunken Temple", "Minefield", "Aspirant's Climb"],
  };
}

// Body/Order de custo 8 ou mais, que o bot não chega a pagar antes do estado do spec.
const TOO_EXPENSIVE_BODY_ORDER = [
  "Elder Dragon",
  "Volibear - Imposing",
  "Corrupted Dragon",
  "The Ruination",
  "Mordekaiser - Dominating",
  "Dazzling Aurora",
  "Wrath of the Freljord",
  "Mountain Drake",
  "Cataclysmic Duel",
  "Trove Golem",
  "Remember the Fallen",
  "Harnessed Dragon",
];

// Deck do bot estreito (#1489): só as cartas que o spec precisa são pagáveis com runas Body/Order,
// então o estado não depende de como o bot escolhe entre muitas jogadas.
function narrowGaren(cards: readonly string[]): DeckFile {
  return {
    legend: "Garen - Might of Demacia",
    champion: "Garen - Commander",
    mainDeck: [...cards, ...TOO_EXPENSIVE_BODY_ORDER.slice(cards.length - 1)].map((name) => ({
      name,
      count: 3,
    })),
    runes: [
      { name: "Body Rune", count: 6 },
      { name: "Order Rune", count: 6 },
    ],
    battlefields: ["Trifarian War Camp", "Altar to Unity", "Navori Fighting Pit"],
  };
}

export const PIERCING_BOT_DECK = narrowGaren(["Crackshot Corsair", "Petty Officer"]);
export const RECALL_BOT_DECK = narrowGaren(["Faithful Manufactor"]);

export const COMBAT_SPELL_DECK = calmIrelia(["Clockwork Keeper", "Playful Phantom"]);
export const COMBAT_SPELL_BOT_DECK = calmIrelia(["Clockwork Keeper", "En Garde"]);
export const BLOCK_BOT_DECK = calmIrelia(["Clockwork Keeper", "Block"]);
