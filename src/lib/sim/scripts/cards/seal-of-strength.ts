import type { CardScript } from "../schema";

/** ":rb_exhaust:: [Reaction] — [Add] :rb_rune_body:." */
export const SEAL_OF_STRENGTH: CardScript = {
  name: "Seal of Strength",
  abilities: [
    {
      id: "addBody",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", power: ["body"] },
    },
  ],
};
