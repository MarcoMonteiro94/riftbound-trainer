import type { CardScript } from "../schema";

/** "[Vision]. Other friendly units have [Vision]." */
export const GEMCRAFT_SEER: CardScript = {
  name: "Gemcraft Seer",
  abilities: [
    {
      id: "otherFriendlyVision",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", self: false },
          op: { kind: "grantKeyword", keyword: { id: "vision" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "vision" }],
};
