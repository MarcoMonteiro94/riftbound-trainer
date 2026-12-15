import type { CardScript } from "../schema";

/**
 * "When you hold here, your non-token units cost :rb_energy_1: more to play
 * this turn." A `once`-less Delayed Passive for this turn whose `modifyCost`
 * increase targets the controller's non-token unit cards on the chain while
 * they are being played (356.3).
 */
export const VAULTS_OF_HELIA: CardScript = {
  name: "Vaults of Helia",
  abilities: [
    {
      id: "onHoldUnitsCostMore",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "nonTokenUnitsCostMore",
            kind: "passive",
            effects: [
              {
                affects: {
                  type: "unit",
                  controller: "friendly",
                  token: false,
                  zone: "chain",
                },
                op: { kind: "modifyCost", increase: { energy: 1 } },
                duration: "thisTurn",
              },
            ],
          },
        },
      },
    },
  ],
};
