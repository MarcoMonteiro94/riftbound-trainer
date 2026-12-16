import type { CardScript } from "../schema";

/**
 * "My Might is increased by the number of cards in your trash.
 * At the start of your Beginning Phase, recycle 3 from your trash."
 */
export const DR_MUNDO_EXPERT: CardScript = {
  name: "Dr. Mundo - Expert",
  abilities: [
    {
      id: "mightFromTrash",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyMight",
            amount: { countOf: { zone: "trash", controller: "friendly" } },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "beginningRecycle",
      kind: "triggered",
      trigger: { event: "phaseStarted", phase: "beginning", player: "you" },
      effect: {
        kind: "recycle",
        target: { zone: "trash", controller: "friendly" },
        amount: 3,
      },
    },
  ],
};
