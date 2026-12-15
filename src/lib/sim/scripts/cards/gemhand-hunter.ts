import type { CardScript } from "../schema";

/** "[Hunt]. [Level 6][>] I have +1 :rb_might:." */
export const GEMHAND_HUNTER: CardScript = {
  name: "Gemhand Hunter",
  abilities: [],
  keywords: [
    { id: "hunt" },
    {
      id: "level",
      value: 6,
      ability: {
        id: "levelMight",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 1 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
