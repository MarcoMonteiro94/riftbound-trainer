import type { CardScript } from "../schema";

/** "When I attack, ready another friendly unit." */
export const TWILIGHT_REVELER: CardScript = {
  name: "Twilight Reveler",
  abilities: [
    {
      id: "onAttackReadyAnother",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", self: false },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "ready", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
