/**
 * #1405: the text of every card Riot corrected is versioned in
 * `overrides.json` (`errata`) and is what the catalog, so the card page, the
 * zoom and the match, shows.
 */

import { describe, expect, it } from "vitest";
import { cardErrata, findCatalogCard } from "@/lib/sim/cards";
import { cardOverridesSchema } from "@/lib/sim/cards/catalog-schema";
import overridesJson from "@/lib/sim/cards/data/overrides.json";
import { buildRiftHuntCatalog } from "../../../tools/rifthunt";
import { rifthuntBulkCardSchema, rifthuntCardSchema } from "../../../tools/rifthunt";
import fixture from "./fixtures/rifthunt-catalog.json";

const ERRATA_CARDS = {
  "2025-10-21": [
    "Ava Achiever",
    "Baited Hook",
    "Blind Fury",
    "Clockwork Keeper",
    "Convergent Mutation",
    "Annie - Dark Child",
    "Dazzling Aurora",
    "Disintegrate",
    "Dragon's Rage",
    "Dune Drake",
    "Highlander",
    "Karma - Channeler",
    "Kinkou Monk",
    "Nocturne - Horrifying",
    "Pack of Wonders",
    "Portal Rescue",
    "Promising Future",
    "Ravenborn Tome",
    "Salvage",
    "Sigil of the Storm",
    "Sona - Harmonious",
    "Targon's Peak",
    "Teemo - Strategist",
    "Sett - The Boss",
    "The Dreaming Tree",
    "The Syren",
    "Tideturner",
    "Yasuo - Unforgiven",
    "Unlicensed Armory",
    "Void Gate",
    "Zhonya's Hourglass",
  ],
  "2026-01-14": [
    "Falling Star",
    "Icathian Rain",
    "Reinforce",
    "Arise!",
    "Blood Rush",
    "Deathgrip",
    "Edge of Night",
    "Janna - Savior",
    "Jax - Unmatched",
    "Kato the Arm",
    "Rek'Sai - Swarm Queen",
    "Rell - Magnetic",
    "Tianna Crownguard",
    "Rek'sai - Void Burrower",
    "Void Rush",
    "Yone - Blademaster",
  ],
  "2026-04-03": [
    "Guards!",
    "Relentless Pursuit",
    "Death from Below",
    "Bone Skewer",
    "LeBlanc - Deceiver",
    "Mirror Image",
    "Keeper of Masks",
    "Rengar - Trophy Hunter",
  ],
} as const;

const { errata } = cardOverridesSchema.parse(overridesJson);
const names = Object.values(ERRATA_CARDS).flat();

describe("official errata (#1405)", () => {
  it("covers the 55 cards of the three documents, each with date and source", () => {
    expect(names).toHaveLength(55);
    expect(Object.keys(errata!).sort()).toEqual([...names].sort());
    for (const [date, cards] of Object.entries(ERRATA_CARDS)) {
      for (const name of cards) {
        expect(errata![name]!.date, name).toBe(date);
        expect(errata![name]!.source, name).toMatch(/^https:\/\/playriftbound\.com\//);
        expect(cardErrata(name)?.date, name).toBe(date);
      }
    }
    expect(cardErrata("Daring Poro")).toBeNull();
  });

  it("is the text the catalog shows for every listed card", () => {
    for (const name of names) {
      expect(findCatalogCard(name)?.rulesText, name).toEqual(errata![name]!.rulesText);
    }
  });

  it("shows the new wording, not the printed one", () => {
    const text = (name: string) => findCatalogCard(name)!.rulesText.join(" ");
    expect(text("Zhonya's Hourglass")).toContain("Heal that unit, exhaust it, and recall it.");
    expect(text("Tianna Crownguard")).toContain("can't gain points");
    expect(text("Teemo - Strategist")).not.toContain("played from");
  });

  it("survives a re-import: the errata wins over the source text", () => {
    const bulk = fixture.bulk.map((card) => rifthuntBulkCardSchema.parse(card));
    const search = fixture.search.map((card) => rifthuntCardSchema.parse(card));
    const name = buildRiftHuntCatalog(bulk, search).cards.find(
      (card) => card.rulesText.length,
    )!.name;
    const { cards } = buildRiftHuntCatalog(bulk, search, {
      errata: { [name]: { date: "2026-01-14", source: "https://x.test/", rulesText: ["New."] } },
    });
    expect(cards.find((card) => card.name === name)!.rulesText).toEqual(["New."]);
  });
});
