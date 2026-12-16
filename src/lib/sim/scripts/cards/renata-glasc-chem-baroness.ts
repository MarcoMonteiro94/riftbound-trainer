import type { CardScript } from "../schema";

/**
 * "When you or an ally hold, you may exhaust me to play a Gold gear token
 * exhausted.
 * While your score is within 3 points of the Victory Score, your Gold [ADD] an
 * additional [1]."
 */
export const RENATA_GLASC_CHEM_BARONESS: CardScript = {
  name: "Renata Glasc - Chem-Baroness",
  abilities: [
    {
      id: "onHoldPlayGold",
      kind: "triggered",
      optional: true,
      cost: { exhaustSelf: true },
      trigger: { event: "scored", method: "hold", player: "you" },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    },
    {
      id: "goldAddsEnergyNearVictory",
      kind: "passive",
      condition: { kind: "withinVictoryScore", whose: "you", distance: 3 },
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "bonusAdd",
            source: { type: "gear", name: "Gold", controller: "friendly" },
            energy: 1,
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
