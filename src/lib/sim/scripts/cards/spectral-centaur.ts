import type { CardScript } from "../schema";

/** "When another friendly unit dies, give me +2 :rb_might: this turn." */
export const SPECTRAL_CENTAUR: CardScript = {
  name: "Spectral Centaur",
  abilities: [
    {
      id: "onOtherFriendlyDeathGrow",
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "friendly", not: { self: true } },
      },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    },
  ],
};
