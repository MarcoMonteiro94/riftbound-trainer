import type { CardScript } from "../schema";

/**
 * "Each spell that chooses one or more units here that are friendly to it
 * costs :rb_rune_rainbow: less." Applies to either player's spells that
 * choose at least one unit at this battlefield controlled by the spell's
 * controller.
 */
export const SANDSWEPT_TOMB: CardScript = {
  name: "Sandswept Tomb",
  abilities: [
    {
      id: "spellsChoosingFriendlyUnitHereCostLess",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            sourceType: "spell",
            choosesTarget: { type: "unit", controller: "friendly", location: "here" },
            discount: { component: "power", amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
        {
          affects: { player: "opponent" },
          op: {
            kind: "modifyCost",
            sourceType: "spell",
            choosesTarget: { type: "unit", controller: "friendly", location: "here" },
            discount: { component: "power", amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
