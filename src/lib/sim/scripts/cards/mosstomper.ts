import type { CardScript } from "../schema";

/** "[Hunt 2]. [Level 3][>] I have +1 [Might] and [Deflect]." */
export const MOSSTOMPER: CardScript = {
  name: "Mosstomper",
  abilities: [],
  keywords: [
    { id: "hunt", value: 2 },
    {
      id: "level",
      value: 3,
      ability: {
        id: "level3MightDeflect",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 1 },
            duration: "whileSourceOnBoard",
          },
          {
            affects: "self",
            op: { kind: "grantKeyword", keyword: { id: "deflect" } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
