import type { CardScript } from "../schema";

/** "When another friendly unit dies, gain 1 XP." */
export const VICIOUS_SNAPJAWS: CardScript = {
  name: "Vicious Snapjaws",
  abilities: [
    {
      id: "onOtherFriendlyDeathGainXp",
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "friendly", not: { self: true } },
      },
      effect: { kind: "gainXp", amount: 1 },
    },
  ],
};
