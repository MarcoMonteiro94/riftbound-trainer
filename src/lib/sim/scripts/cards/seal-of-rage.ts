import type { CardScript } from "../schema";

/** ":rb_exhaust:: [Reaction] — [Add] :rb_rune_fury:." */
export const SEAL_OF_RAGE: CardScript = {
  name: "Seal of Rage",
  abilities: [
    {
      id: "addFury",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", power: ["fury"] },
    },
  ],
};
