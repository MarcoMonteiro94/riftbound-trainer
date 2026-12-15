import type { CardScript } from "../schema";

/** "[Hunt]. Spend 2 XP: [Buff] me. (Give me a +1 :rb_might: buff if I don't have one.)" */
export const ENTHRALLING_PROTECTOR: CardScript = {
  name: "Enthralling Protector",
  abilities: [
    {
      id: "spendXpBuffSelf",
      kind: "activated",
      cost: { spendXp: 2 },
      effect: { kind: "buff", target: "self" },
    },
  ],
  keywords: [{ id: "hunt" }],
};
