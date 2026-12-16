import { describe, expect, it } from "vitest";
import { getCardCatalog } from "@/lib/sim/cards/catalog";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";

/** The RADIANCE lot 2 (Mind and Body) of #554. */
const LOT = [
  "Riptide Mage",
  "Improvised Projectile",
  "Clocktower Guardian",
  "Gravity Field",
  "Resource Extractor",
  "Kai'Sa - Rebel",
  "Mysterious Chronomancer",
  "Seraphine - Inspiring",
  "Trinket Peddler",
  "Ekko - Ingenious",
  "High Note",
  "The Empyrean",
  "Clanging Sentry",
  "Fanfare",
  "Industrious Mechsmith",
  "Orianna - Mechanical Marvel",
  "Parallel Convergence",
  "Piltovan Guidebot",
  "Scrutinizing Scope",
  "Spirit of the Forge",
  "Strigian Oracle",
  "Supernova",
  "Zero Point Inflection",
  "K'Sante - Courageous",
  "Hold 'Em",
  "Evelynn - Consuming",
  "Staunch Survivor",
  "Skystrike Squadron",
  "Pillaged Armory",
  "Portable Portal",
  "Nazuman Ntofo",
  "Elnuk Herd",
  "Stalwart Goatherd",
  "Wrath of the Freljord",
  "Armored Tusker",
  "Primordial Roar",
  "Avalanche",
  "Bloodscent Swarm",
  "Cataclysm",
  "Graves - Blasting Through",
  "Jarvan IV - Martial Paragon",
  "Overloaded Traveler",
  "Raving Witness",
  "Seraphic Wyvern",
  "Sneaky Zeebles",
  "Titanic Shrine",
];

describe("RADIANCE lot 2 (Mind and Body)", () => {
  it("has the 46 cards of the issue, all in the catalog", () => {
    expect(new Set(LOT).size).toBe(46);
    const names = new Set(getCardCatalog().map((card) => card.name));
    expect(LOT.filter((name) => !names.has(name))).toEqual([]);
  });

  it("scripts every card, and the script carries the card's name", () => {
    const missing = LOT.filter((name) => !Object.hasOwn(CARD_SCRIPTS, name));
    expect(missing).toEqual([]);
    for (const name of LOT) expect(CARD_SCRIPTS[name]!.name).toBe(name);
  });
});
