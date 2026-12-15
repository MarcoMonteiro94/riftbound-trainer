import type { CardScript } from "../schema";

/** ":rb_exhaust:: [Reaction] — [Add] :rb_rune_order:." */
export const SEAL_OF_UNITY: CardScript = {
  name: "Seal of Unity",
  abilities: [
    {
      id: "addOrder",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", power: ["order"] },
    },
  ],
};
