import type { CardScript } from "../schema";

/**
 * "When you defend here, choose a unit. It gains [Shield 2] this combat."
 * The Defend Trigger fires when the battlefield's controller is the Defender;
 * the Shield is a stored keyword effect that ends with the Combat (468.7.c).
 */
export const FORTIFIED_POSITION: CardScript = {
  name: "Fortified Position",
  abilities: [
    {
      id: "onDefendShield",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "defender", player: "opponent", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          {
            kind: "grantKeyword",
            target: { bound: "unit" },
            keyword: "shield",
            value: 2,
            duration: "thisCombat",
          },
        ],
      },
    },
  ],
};
