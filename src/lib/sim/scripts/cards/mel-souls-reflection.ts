import type { CardScript } from "../schema";

/**
 * "When you empower something else, empower me. (I become Empowered if I'm not
 * already.) Disempower me, :rb_exhaust:: Give a unit at a battlefield -2
 * :rb_might: this turn."
 */
export const MEL_SOULS_REFLECTION: CardScript = {
  name: "Mel - Soul's Reflection",
  abilities: [
    {
      id: "onEmpowerOtherEmpowerMe",
      kind: "triggered",
      trigger: {
        event: "becameEmpowered",
        player: "you",
        filter: { not: { self: true } },
      },
      effect: { kind: "empower", target: "self" },
    },
    {
      id: "disempowerGiveMinusTwo",
      kind: "activated",
      cost: { disempowerSelf: true, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "battlefield" },
            count: { exact: 1 },
            bind: "unit",
          },
          {
            kind: "giveMight",
            target: { bound: "unit" },
            amount: -2,
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
