import type { CardScript } from "../schema";

/**
 * "Your units have +2 :rb_might:. When you play a unit, kill this."
 */
export const EPHEMERAL_WARD: CardScript = {
  name: "Ephemeral Ward",
  abilities: [
    {
      id: "friendlyUnitsPlusTwo",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly" },
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "onPlayUnitKillThis",
      kind: "triggered",
      trigger: { event: "cardPlayed", player: "you", filter: { type: "unit" } },
      effect: { kind: "kill", target: "self" },
    },
  ],
};
