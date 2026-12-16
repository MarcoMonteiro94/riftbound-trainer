import type { CardScript } from "../schema";

/**
 * ":rb_exhaust:: [Reaction] — Draw 1. Use only if you've chosen enemy units
 * and/or gear twice this turn with spells or unit abilities."
 */
export const EZREAL_PRODIGAL_EXPLORER: CardScript = {
  name: "Ezreal - Prodigal Explorer",
  abilities: [
    {
      id: "drawIfChosenTwice",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      condition: {
        kind: "chosenCount",
        whose: "you",
        target: { type: ["unit", "gear"], controller: "enemy" },
        source: "spellOrUnitAbility",
        compare: { op: "gte", value: 2 },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
