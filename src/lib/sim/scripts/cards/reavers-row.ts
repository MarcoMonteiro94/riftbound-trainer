import type { CardScript } from "../schema";

/** "When you defend here, you may move a friendly unit here to base." */
export const REAVERS_ROW: CardScript = {
  name: "Reaver's Row",
  abilities: [
    {
      id: "onDefendMoveToBase",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "defender", player: "opponent", here: true },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", controller: "friendly", location: "here" },
              count: { exact: 1 },
              bind: "unit",
            },
            { kind: "move", units: { bound: "unit" }, to: "base" },
          ],
        },
      },
    },
  ],
};
