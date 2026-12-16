import type { CardScript } from "../schema";

/**
 * "[Action]. Give a friendly unit +3 :rb_might: this turn. When it wins a
 * combat this turn, gain 2 XP."
 */
export const GRIM_RESOLVE: CardScript = {
  name: "Grim Resolve",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "giveMight", target: { bound: "unit" }, amount: 3, duration: "thisTurn" },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "onBuffTargetWinsCombatGainXp",
            kind: "triggered",
            trigger: {
              event: "combatEnded",
              filter: { in: { bound: "unit" } },
              combatResult: "win",
            },
            effect: { kind: "gainXp", amount: 2 },
          },
        },
      },
    ],
  },
};
