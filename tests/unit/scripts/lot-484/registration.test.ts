import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { buildScriptMap } from "@/lib/sim/scripts";

const CARDS = [
  "Master Yi - Wuju Bladesman",
  "Mask of Foresight",
  "Noxus Saboteur",
  "Unyielding Spirit",
  "Mageseeker Warden",
  "Ezreal - Dashing",
  "Forgotten Monument",
  "Rockfall Path",
  "Maduli the Gatekeeper",
] as const;

describe("issue #484: the nine cards are registered and Trainer-ready", () => {
  it("registers every module and passes script validation", () => {
    const modules = CARD_SCRIPT_MODULES.filter((module) =>
      CARDS.includes((module as { name: string }).name as (typeof CARDS)[number]),
    );
    expect(modules).toHaveLength(CARDS.length);
    expect(Object.keys(buildScriptMap(modules)).sort()).toEqual([...CARDS].sort());
    for (const name of CARDS) {
      expect(Object.hasOwn(CARD_SCRIPTS, name), name).toBe(true);
      expect(hasRulesScript(name), name).toBe(true);
      expect(cardRulesSupport(findCatalogCard(name)!), name).toBe(true);
    }
  });
});
