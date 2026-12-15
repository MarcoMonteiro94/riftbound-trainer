import type { CardScript } from "../schema";

/**
 * "When combat starts here, the attacker and defender each [Add]
 * :rb_energy_1:." The event player is the attacker; the triggered ability runs
 * as the attacker and Adds 1 Energy to each player's Rune Pool.
 */
export const THRESHOLD_OF_THE_GRAY: CardScript = {
  name: "Threshold of the Gray",
  abilities: [
    {
      id: "onCombatStartBothAddEnergy",
      kind: "triggered",
      actor: "eventPlayer",
      trigger: { event: "combatStarted", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "add", energy: 1, player: "you" },
          { kind: "add", energy: 1, player: "opponent" },
        ],
      },
    },
  ],
};
