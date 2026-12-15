import type { CardScript } from "../schema";

/**
 * "[Equip] [1][calm]. As this is attached to a unit, copy that unit's text to
 * this Equipment's effect text for as long as this is attached to it."
 */
export const SVELLSONGUR: CardScript = {
  name: "Svellsongur",
  abilities: [
    {
      id: "copyEquippedText",
      kind: "triggered",
      trigger: { event: "attached", attachFilter: { self: true } },
      effect: {
        kind: "copyRulesText",
        target: "self",
        from: { bound: "it" },
        duration: "whileSourceAttached",
      },
    },
  ],
  keywords: [{ id: "equip", value: { energy: 1, power: ["calm"] } }],
};
