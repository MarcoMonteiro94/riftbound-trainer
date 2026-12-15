import type { CardScript } from "../schema";

/** "[Hidden]. When you play me, give me +3 Might this turn." */
export const TEEMO_SCOUT: CardScript = {
  name: "Teemo - Scout",
  keywords: [{ id: "hidden" }],
  abilities: [
    {
      id: "onPlayBuff",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "giveMight", target: "self", amount: 3, duration: "thisTurn" },
    },
  ],
};
