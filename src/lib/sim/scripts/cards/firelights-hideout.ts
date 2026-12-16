import type { CardScript } from "../schema";

/** "When you conquer here, the next unit you play this turn has [Accelerate]." */
export const FIRELIGHTS_HIDEOUT: CardScript = {
  name: "Firelights' Hideout",
  abilities: [
    {
      id: "onConquerNextUnitAccelerate",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true, filter: { type: "unit" } },
          ability: {
            id: "nextUnitAccelerate",
            kind: "passive",
            effects: [
              {
                affects: { type: "unit", controller: "friendly", zone: "chain" },
                op: { kind: "grantKeyword", keyword: { id: "accelerate" } },
                duration: "thisTurn",
              },
            ],
          },
        },
      },
    },
  ],
};
