import { describe, expect, it } from "vitest";
import { cardRulesSupport, findCatalogCard, hasRulesScript } from "@/lib/sim/cards";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { CARD_SCRIPT_MODULES } from "@/lib/sim/scripts/cards/modules";
import { buildScriptMap } from "@/lib/sim/scripts";

const CARDS = [
  "Nocturne - Horrifying",
  "Twisted Fate - Gambler",
  "Void Hatchling",
  "Rek'Sai - Swarm Queen",
  "Lightning Rush",
] as const;

describe("issue #460: registry and rules support", () => {
  it("registers every card of the lot and marks it Trainer-ready", () => {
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
