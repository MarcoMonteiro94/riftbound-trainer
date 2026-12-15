import type { CardScript } from "../schema";

/** "Your Mechs have [Vision]." */
export const FORECASTER: CardScript = {
  name: "Forecaster",
  abilities: [
    {
      id: "friendlyMechsVision",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", tags: ["Mech"] },
          op: { kind: "grantKeyword", keyword: { id: "vision" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
