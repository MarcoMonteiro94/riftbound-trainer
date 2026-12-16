import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";

/** RADIANCE (RAD) lote 3 (Chaos e Order), issue #555. */
export const LOT_555 = [
  "Reckless Innovator",
  "An Offer You Can't Refuse",
  "Satchel Charge",
  "Angler Wyrm",
  "Bushwhack Trap",
  "The Good Stuff",
  "Disposal Expert",
  "Evelynn - In Control",
  "Siren of the Shallows",
  "Bedeviling Stranger",
  "Demon Shade",
  "Momentary Companion",
  "The Waters' Wage",
  "Gutter Guardian",
  "Siren's Song",
  "Explosimian",
  "Lulu - Whimsical",
  "Mechanical Bandit",
  "Pitiless Stalker",
  "Riven - Deserter",
  "Suave Negotiator",
  "Transpositionist",
  "Ziggs - Explosive",
  "One-Two Punch",
  "Jarvan IV - Royal Heir",
  "Hunting Dog",
  "Mournful Spirit",
  "Dune Devourer",
  "Concert Poster",
  "Dockside Lock-Up",
  "Protector's Shield",
  "For Demacia!",
  "Rousing Display",
  "Party Crasher",
  "Steadfast Outrider",
  "Battlefield Armorer",
  "Burn Away",
  "Demacian Illuminators",
  "Heimerdinger - Academy Instructor",
  "Herald of the Emperor",
  "Meticulous Restorationist",
  "Mordekaiser - Dominating",
  "Raucous Anthem",
  "Remember the Fallen",
  "Seraphine - Not Alone",
  "Trifarian Captain",
];

describe("lot #555: registry and rules support", () => {
  it("registers all 46 scripts and marks every card Trainer-ready", () => {
    expect(new Set(LOT_555).size).toBe(46);
    for (const name of LOT_555) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      const card = findCatalogCard(name);
      expect(card, name).toBeDefined();
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(card!), name).toBe(true);
    }
  });
});
