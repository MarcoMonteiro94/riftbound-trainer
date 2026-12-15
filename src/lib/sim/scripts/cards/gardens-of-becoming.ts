import type { CardScript } from "../schema";

/**
 * "Units here have ':rb_exhaust:: Gain 1 XP.'" The activated ability is
 * granted to every unit at this battlefield, both sides' (layer 3).
 */
export const GARDENS_OF_BECOMING: CardScript = {
  name: "Gardens of Becoming",
  abilities: [
    {
      id: "hereGainXpAbility",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here" },
          op: {
            kind: "grantAbility",
            ability: {
              id: "unitGainXp",
              kind: "activated",
              cost: { exhaustSelf: true },
              effect: { kind: "gainXp", amount: 1 },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
