import type { CardScript } from "../schema";

/**
 * "Deal 2 to a unit. Its controller may play this spell again for
 * :rb_rune_rainbow:. If they do, this deals 1 additional Bonus Damage for each
 * time this spell has dealt damage this turn."
 */
export const DANCING_GRENADE: CardScript = {
  name: "Dancing Grenade",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "target",
      },
      {
        kind: "deal",
        target: { bound: "target" },
        amount: 2,
        bonus: { dealtDamageThisTurn: "self" },
      },
      {
        kind: "playAgain",
        player: { controllerOf: { bound: "target" } },
        cost: { power: ["A"] },
      },
    ],
  },
};
