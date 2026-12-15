import type { CardScript } from "../schema";

/**
 * "[Reaction]. If an enemy unit has died this turn, this costs :rb_energy_2:
 * less. Draw 2."
 */
export const SPOILS_OF_WAR: CardScript = {
  name: "Spoils of War",
  abilities: [
    {
      id: "costLessIfEnemyDied",
      kind: "passive",
      condition: { kind: "unitDiedThisTurn", whose: "opponent" },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", discount: { amount: 2 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  effect: { kind: "draw", amount: 2 },
};
