import type { CardScript } from "../schema";

/**
 * "When I move to a battlefield, you may move an enemy unit to that
 * battlefield." `eventLocation: "to"` is that Move's destination; an enemy
 * already there is not a legal choice (`not: { location: "here" }`).
 */
export const IRRESISTIBLE_FAEFOLK: CardScript = {
  name: "Irresistible Faefolk",
  abilities: [
    {
      id: "onMoveMayMoveEnemy",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: {
                type: "unit",
                controller: "enemy",
                not: { location: "here" },
              },
              count: { exact: 1 },
              bind: "enemy",
            },
            { kind: "move", units: { bound: "enemy" }, to: { eventLocation: "to" } },
          ],
        },
      },
    },
  ],
};
