import type { CardScript } from "../schema";

/**
 * "Your gear have [Deflect]."
 */
export const WATCHFUL_CURATOR: CardScript = {
  name: "Watchful Curator",
  abilities: [
    {
      id: "friendlyGearDeflect",
      kind: "passive",
      effects: [
        {
          affects: { type: "gear", controller: "friendly" },
          op: { kind: "grantKeyword", keyword: { id: "deflect" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
