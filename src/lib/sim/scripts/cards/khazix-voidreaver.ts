import type { CardScript } from "../schema";

/**
 * "When you win a combat, gain 1 XP. / Spend 1 XP, :rb_exhaust:: [Buff] a unit.
 * / Spend 2 XP, :rb_exhaust:: Move an exhausted friendly unit from a
 * battlefield to its base."
 */
export const KHAZIX_VOIDREAVER: CardScript = {
  name: "Kha'Zix - Voidreaver",
  abilities: [
    {
      id: "onWinCombatGainXp",
      kind: "triggered",
      trigger: { event: "combatEnded", player: "you" },
      effect: { kind: "gainXp", amount: 1 },
    },
    {
      id: "spendXpBuffUnit",
      kind: "activated",
      cost: { spendXp: 1, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "buff", target: { bound: "unit" } },
        ],
      },
    },
    {
      id: "spendXpMoveExhaustedToBase",
      kind: "activated",
      cost: { spendXp: 2, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              type: "unit",
              controller: "friendly",
              exhausted: true,
              location: "battlefield",
            },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "move", units: { bound: "unit" }, to: "base" },
        ],
      },
    },
  ],
};
