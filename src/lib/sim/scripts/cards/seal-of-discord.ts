import type { CardScript } from "../schema";

/** ":rb_exhaust:: [Reaction] — [Add] :rb_rune_chaos:." */
export const SEAL_OF_DISCORD: CardScript = {
  name: "Seal of Discord",
  abilities: [
    {
      id: "addChaos",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", power: ["chaos"] },
    },
  ],
};
