import type { CardScript } from "../schema";

/** "[Level 11][>] I have +4 :rb_might:." */
export const TARGONIAN_VISIONARY: CardScript = {
  name: "Targonian Visionary",
  abilities: [],
  keywords: [
    {
      id: "level",
      value: 11,
      ability: {
        id: "levelMight",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 4 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
