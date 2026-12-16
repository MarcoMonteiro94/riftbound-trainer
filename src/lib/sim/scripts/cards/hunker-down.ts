import type { CardScript } from "../schema";

/**
 * "[Reaction]. Ready a friendly unit. It can't move this turn. Draw 1."
 */
export const HUNKER_DOWN: CardScript = {
  name: "Hunker Down",
  abilities: [],
  keywords: [{ id: "reaction" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "ready", target: { bound: "unit" } },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "chosenUnitCantMove",
            kind: "passive",
            effects: [
              {
                affects: { bound: "unit" },
                op: { kind: "restriction", action: "move" },
                duration: "thisTurn",
              },
            ],
          },
        },
      },
      { kind: "draw", amount: 1 },
    ],
  },
};
