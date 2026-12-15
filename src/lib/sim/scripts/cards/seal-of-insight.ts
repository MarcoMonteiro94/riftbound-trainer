import type { CardScript } from "../schema";

/** ":rb_exhaust:: [Reaction] — [Add] :rb_rune_mind:." */
export const SEAL_OF_INSIGHT: CardScript = {
  name: "Seal of Insight",
  abilities: [
    {
      id: "addMind",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", power: ["mind"] },
    },
  ],
};
