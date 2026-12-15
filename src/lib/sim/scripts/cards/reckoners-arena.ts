import type { CardScript } from "../schema";

/** "When you hold here, activate the conquer effects of units here." */
export const RECKONERS_ARENA: CardScript = {
  name: "Reckoner's Arena",
  abilities: [
    {
      id: "onHoldActivateConquer",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: {
        kind: "activateConquer",
        units: { type: "unit", location: "here" },
      },
    },
  ],
};
