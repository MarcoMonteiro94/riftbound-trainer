import type { CardScript } from "../schema";

/** ":rb_energy_1:, :rb_exhaust:: Buff a friendly unit." */
export const LEE_SIN_BLIND_MONK: CardScript = {
  name: "Lee Sin - Blind Monk",
  abilities: [
    {
      id: "buffFriendly",
      kind: "activated",
      cost: { energy: 1, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "buff", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
