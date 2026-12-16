import type { CardScript } from "../schema";

/** "When you defend here, choose a unit you control here. Give it [Tank] this combat." */
export const DURAND_MEMORIAL: CardScript = {
  name: "Durand Memorial",
  abilities: [
    {
      id: "onDefendGiveTank",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "defender", player: "opponent", here: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", location: "here" },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "grantKeyword",
            target: { bound: "unit" },
            keyword: "tank",
            duration: "thisCombat",
          },
        ],
      },
    },
  ],
};
