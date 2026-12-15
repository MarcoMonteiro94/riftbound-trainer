import type { CardScript } from "../schema";

/**
 * "When I attack, you may pay [1] to give a unit here -1 Might this turn."
 * The optional cost is the Triggered Ability's base cost (383.3.a–b).
 */
export const ICEVALE_ARCHER: CardScript = {
  name: "Icevale Archer",
  abilities: [
    {
      id: "onAttackPayGiveMinusOne",
      kind: "triggered",
      trigger: { event: "combatStarted", role: "attacker", filter: { self: true } },
      optional: true,
      cost: { energy: 1 },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "here" },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "giveMight",
            target: { bound: "unit" },
            amount: -1,
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
