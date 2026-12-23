import type { CardScript } from "../schema";

/**
 * "When you conquer here, if you assigned 3 or more excess damage, play a 1
 * :rb_might: Bird unit token with [Deflect]."
 */
export const TRAPPING_GROUNDS: CardScript = {
  name: "Trapping Grounds",
  abilities: [
    {
      id: "onConquerHereExcessBird",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        player: "you",
        here: true,
        condition: {
          kind: "excessDamageAssigned",
          whose: "you",
          compare: { op: "gte", value: 3 },
        },
      },
      effect: {
        kind: "playToken",
        token: "Bird",
        count: 1,
        location: "chosen",
        keywords: [{ id: "deflect" }],
      },
    },
  ],
};
