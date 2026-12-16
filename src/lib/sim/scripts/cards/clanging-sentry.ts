import type { CardScript } from "../schema";

/** "Your Mechs have [Disarm]." */
export const CLANGING_SENTRY: CardScript = {
  name: "Clanging Sentry",
  abilities: [
    {
      id: "friendlyMechsDisarm",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", tags: ["Mech"] },
          op: { kind: "grantKeyword", keyword: { id: "disarm" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
