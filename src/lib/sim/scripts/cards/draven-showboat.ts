import type { CardScript } from "../schema";

/** "My Might is increased by your points." */
export const DRAVEN_SHOWBOAT: CardScript = {
  name: "Draven - Showboat",
  abilities: [
    {
      id: "mightFromPoints",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: { points: "you" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
