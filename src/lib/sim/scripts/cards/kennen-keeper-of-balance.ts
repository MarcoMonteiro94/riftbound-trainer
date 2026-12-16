import type { CardScript } from "../schema";

/**
 * "[Hidden]. When you play me or I attack, you may pay :rb_energy_2: to
 * [Stun] a unit. While there's a stunned enemy unit here, I have +2
 * :rb_might:."
 */
export const KENNEN_KEEPER_OF_BALANCE: CardScript = {
  name: "Kennen - Keeper of Balance",
  abilities: [
    {
      id: "onPlayPayStun",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      cost: { energy: 2 },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "stun", target: { bound: "unit" } },
        ],
      },
    },
    {
      id: "onAttackPayStun",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      cost: { energy: 2 },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "stun", target: { bound: "unit" } },
        ],
      },
    },
    {
      id: "mightWithStunnedEnemyHere",
      kind: "passive",
      condition: {
        kind: "count",
        filter: { type: "unit", controller: "enemy", location: "here", stunned: true },
        compare: { op: "gte", value: 1 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 2 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "hidden" }],
};
