import type { CardScript } from "../schema";

/** "[Reaction], :rb_exhaust:: [Add] :rb_rune_rainbow:." (Abilities that add resources can't be reacted to.) */
export const WANDERERS_SEAL: CardScript = {
  name: "Wanderer's Seal",
  abilities: [
    {
      id: "add",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", power: ["A"] },
    },
  ],
};
