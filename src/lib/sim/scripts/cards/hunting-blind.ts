import type { CardScript } from "../schema";

/**
 * "[Deploy]. When you play this, you may move an enemy unit to this
 * battlefield. Friendly units here have [Shield 2]."
 */
export const HUNTING_BLIND: CardScript = {
  name: "Hunting Blind",
  abilities: [
    {
      id: "onPlayMayMoveEnemyHere",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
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
            { kind: "move", units: { bound: "enemy" }, to: "here" },
          ],
        },
      },
    },
    {
      id: "hereFriendlyShield",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly", location: "here" },
          op: { kind: "grantKeyword", keyword: { id: "shield", value: 2 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "deploy" }],
};
