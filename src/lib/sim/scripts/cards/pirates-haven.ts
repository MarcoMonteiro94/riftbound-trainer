import type { CardScript } from "../schema";

/** "When you ready a friendly unit, give it +1 :rb_might: this turn." */
export const PIRATES_HAVEN: CardScript = {
  name: "Pirate's Haven",
  abilities: [
    {
      id: "onReadyFriendlyGiveMight",
      kind: "triggered",
      trigger: {
        event: "readied",
        player: "you",
        filter: { type: "unit", controller: "friendly" },
      },
      effect: { kind: "giveMight", target: { bound: "it" }, amount: 1, duration: "thisTurn" },
    },
  ],
};
