import type { CardScript } from "../schema";

/**
 * "When you play a gear with [Deploy], you may exhaust me and pay [A] to move
 * a friendly unit to that battlefield."
 */
export const JARVAN_IV_EXEMPLAR_OF_DEMACIA: CardScript = {
  name: "Jarvan IV - Exemplar of Demacia",
  abilities: [
    {
      id: "onDeployGearMoveUnit",
      kind: "triggered",
      optional: true,
      cost: { exhaustSelf: true, power: ["A"] },
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "gear", keyword: "deploy" },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "move",
            units: { bound: "unit" },
            to: { type: "battlefield", atEventBattlefield: true },
          },
        ],
      },
    },
  ],
};
