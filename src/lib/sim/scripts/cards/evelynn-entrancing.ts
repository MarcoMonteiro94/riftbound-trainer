import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Backline]. When you play me from face down on your turn, you may
 * move an enemy unit at a different location to my battlefield."
 */
export const EVELYNN_ENTRANCING: CardScript = {
  name: "Evelynn - Entrancing",
  abilities: [
    {
      id: "onPlayFromFacedownMoveEnemy",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: {
          kind: "all",
          conditions: [
            { kind: "playOrigin", origin: "facedown" },
            { kind: "turn", whose: "yours" },
          ],
        },
      },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", controller: "enemy", not: { location: "here" } },
              count: { exact: 1 },
              bind: "enemy",
            },
            { kind: "move", units: { bound: "enemy" }, to: "here" },
          ],
        },
      },
    },
  ],
  keywords: [{ id: "hidden" }, { id: "backline" }],
};
