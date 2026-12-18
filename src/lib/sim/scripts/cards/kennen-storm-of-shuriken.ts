import type { CardScript } from "../schema";

/**
 * "When you play me, [Burn 2]. When I conquer, give a spell in your trash
 * [Flow] equal to its cost this turn." The chosen spell in the Trash gets
 * [Flow] with its printed cost until end of turn.
 */
export const KENNEN_STORM_OF_SHURIKEN: CardScript = {
  name: "Kennen - Storm of Shuriken",
  abilities: [
    {
      id: "onPlayBurnTwo",
      kind: "triggered",
      printedLine: 0,
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "burn", amount: 2 },
    },
    {
      id: "onConquerGiveFlowInTrash",
      kind: "triggered",
      printedLine: 1,
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "spell", controller: "friendly", zone: "trash" },
            count: { exact: 1 },
            bind: "spell",
          },
          {
            kind: "grantKeyword",
            target: { bound: "spell" },
            keyword: "flow",
            value: { printedCost: true },
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
