import type { CardScript } from "../schema";

/**
 * "When you play me, ready a friendly legend. Friendly legends have
 * ':rb_exhaust: : Give a unit +3 :rb_might: this turn.'"
 */
export const HEARTENING_SOUL: CardScript = {
  name: "Heartening Soul",
  abilities: [
    {
      id: "onPlayReadyLegend",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "ready", target: { type: "legend", controller: "friendly" } },
    },
    {
      id: "friendlyLegendsGiveMight",
      kind: "passive",
      effects: [
        {
          affects: { type: "legend", controller: "friendly" },
          op: {
            kind: "grantAbility",
            ability: {
              id: "legendGiveMight",
              kind: "activated",
              cost: { exhaustSelf: true },
              effect: {
                kind: "sequence",
                steps: [
                  { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
                  {
                    kind: "giveMight",
                    target: { bound: "unit" },
                    amount: 3,
                    duration: "thisTurn",
                  },
                ],
              },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
