import type { CardScript } from "../schema";

/**
 * "The first time I move each turn, choose a player. They [Burn 1]." The
 * per-turn limit on the ability is the "first time I move each turn", counted
 * on this object alone (not on every friendly Move).
 */
export const BLADE_TWIRLER: CardScript = {
  name: "Blade Twirler",
  abilities: [
    {
      id: "firstMoveBurnChosen",
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "any", bind: "chosen" },
          {
            kind: "burn",
            who: { boundPlayer: { bound: "chosen" } },
            amount: 1,
          },
        ],
      },
    },
  ],
};
