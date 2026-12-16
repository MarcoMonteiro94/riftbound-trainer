import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { buildScriptMap } from "@/lib/sim/scripts";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";

/** Lote B de #346 implementado no PR (Glowstone fica para a issue de engine #461). */
const LOT = [
  "Acceptable Losses",
  "Invert Timelines",
  "Whirlwind",
  "Cull the Weak",
  "Divine Judgment",
  "King's Edict",
  "Promising Future",
  "Obelisk of Power",
  "The Arena's Greatest",
  "Bewitching Spirit",
  "Frozen Fortress",
  "Blade Twirler",
  "Minah Swiftfoot",
  "Cataclysmic Duel",
];

describe("lot #346: registry and rules support", () => {
  it("every script passes buildScriptMap and is registered by name", () => {
    const modules = CARD_SCRIPT_MODULES.filter((module) =>
      LOT.includes((module as { name: string }).name),
    );
    expect(modules).toHaveLength(LOT.length);
    expect(Object.keys(buildScriptMap(modules)).sort()).toEqual([...LOT].sort());
    for (const name of LOT) expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
  });

  it("rules-support marks every card of the lot Trainer-ready", () => {
    for (const name of LOT) {
      const card = findCatalogCard(name)!;
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(card), name).toBe(true);
    }
  });
});
