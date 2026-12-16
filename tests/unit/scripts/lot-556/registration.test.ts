import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";

/** RADIANCE lote 4 (#556): neutras e multi-domínio. */
const LOT = [
  "Bomb",
  "Bandle Scouts' Academy",
  "Black Market",
  "Black Rose Sanctum",
  "Cosmic Vista",
  "Durand Memorial",
  "Firelights' Hideout",
  "Hunters' Circle",
  "Neeko - Blending In",
  "Packed Amphitheater",
  "Rakelstake",
  "Ruined Monastery",
  "Hexplosive Minefield",
  "Ntofo Strikes",
  "Demacian Standard",
  "The Ball",
  "Ekko - Boy Who Shattered Time",
  "Blade of the Exile",
  "Last Caress",
  "Mordekaiser - Iron Revenant",
  "Chronobreak",
  "Encore",
  "Evelynn - Agony's Embrace",
  "Jarvan IV - Exemplar of Demacia",
  "K'Sante - Pride of Nazumah",
  "Orianna - Lady of Clockwork",
  "Realm of Death",
  "Riven - The Exile",
  "Seraphine - Starry-Eyed Songstress",
  "Ziggs - Hexplosives Expert",
];

describe("lot #556: RAD neutral and multi-domain scripts", () => {
  it("has 30 cards, each in the catalog with a registered script", () => {
    expect(LOT).toHaveLength(30);
    for (const name of LOT) {
      expect(findCatalogCard(name), name).toBeDefined();
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});
