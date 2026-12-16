import type { CardScript } from "../schema";

/**
 * "When a combat that I was in ends, if I haven't been dealt damage this turn,
 * draw 1."
 */
export const AFFECTIONATE_PORO: CardScript = {
  name: "Affectionate Poro",
  abilities: [
    {
      id: "onCombatEndedDrawIfUndamaged",
      kind: "triggered",
      trigger: {
        event: "combatEnded",
        filter: { self: true },
        condition: {
          kind: "not",
          condition: { kind: "hasBeenDealtDamageThisTurn" },
        },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
