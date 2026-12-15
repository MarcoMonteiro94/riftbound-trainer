import type { CardScript } from "../schema";

/**
 * "[Accelerate]. [Assault]. Friendly units played from anywhere other than a
 * player's hand have [Accelerate]."
 */
export const REKSAI_BREACHER: CardScript = {
  name: "Rek'Sai - Breacher",
  abilities: [
    {
      id: "friendlyNonHandAccelerate",
      kind: "passive",
      effects: [
        {
          affects: {
            type: "unit",
            controller: "friendly",
            zone: "chain",
            playedFromHand: false,
          },
          op: { kind: "grantKeyword", keyword: { id: "accelerate" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "accelerate" }, { id: "assault" }],
};
