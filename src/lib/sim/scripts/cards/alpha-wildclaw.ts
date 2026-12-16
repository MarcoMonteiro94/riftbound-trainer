import type { CardScript } from "../schema";

/**
 * "[Tank]. Your units here with less Might than me can't be chosen by enemy
 * spells and abilities."
 */
export const ALPHA_WILDCLAW: CardScript = {
  name: "Alpha Wildclaw",
  abilities: [
    {
      id: "protectWeakerFriendlyUnits",
      kind: "passive",
      effects: [
        {
          affects: {
            type: "unit",
            controller: "friendly",
            location: "here",
            mightBelowSource: true,
          },
          op: { kind: "untargetable", by: "enemy" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "tank" }],
};
