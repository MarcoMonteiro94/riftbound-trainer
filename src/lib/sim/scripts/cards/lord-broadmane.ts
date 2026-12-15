import type { CardScript } from "../schema";

/**
 * "[Ambush]. When you play me, give your other units here [Assault] this turn."
 */
export const LORD_BROADMANE: CardScript = {
  name: "Lord Broadmane",
  abilities: [
    {
      id: "onPlayGiveAssaultHere",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "grantKeyword",
        target: { type: "unit", controller: "friendly", location: "here", self: false },
        keyword: "assault",
        value: 1,
        duration: "thisTurn",
      },
    },
  ],
  keywords: [{ id: "ambush" }],
};
