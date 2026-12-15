import type { CardScript } from "../schema";

/** "[Shield]. :rb_exhaust:: Buff me. I can have any number of buffs." */
export const LEE_SIN_ASCETIC: CardScript = {
  name: "Lee Sin - Ascetic",
  abilities: [
    {
      id: "buffSelf",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: { kind: "buff", target: "self" },
    },
  ],
  keywords: [{ id: "shield" }],
  anyNumberOfBuffs: true,
};
