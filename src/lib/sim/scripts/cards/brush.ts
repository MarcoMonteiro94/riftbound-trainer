import type { CardScript } from "../schema";

/**
 * Brush battlefield token: "Bird, Cat, Dog, Poro, and Ivern units here have +1 Might." Mirrors
 * `TOKEN_DEFINITIONS.Brush` (same ability id, so merging the two does not double it). Left out
 * (#585): "When you score here, you may replace this with the battlefield it replaced."
 */
export const BRUSH_TOKEN: CardScript = {
  name: "Brush",
  abilities: [
    {
      id: "brushMight",
      kind: "passive",
      effects: [
        {
          affects: {
            type: "unit",
            location: "here",
            anyOf: [
              { tags: ["Bird"] },
              { tags: ["Cat"] },
              { tags: ["Dog"] },
              { tags: ["Poro"] },
              { tags: ["Ivern"] },
            ],
          },
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
