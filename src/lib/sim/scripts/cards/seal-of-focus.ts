import type { CardScript } from "../schema";

/** ":rb_exhaust:: [Reaction] — [Add] :rb_rune_calm:." */
export const SEAL_OF_FOCUS: CardScript = {
  name: "Seal of Focus",
  abilities: [
    {
      id: "addCalm",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", power: ["calm"] },
    },
  ],
};
