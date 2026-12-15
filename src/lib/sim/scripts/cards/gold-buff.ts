import type { CardScript } from "../schema";

/**
 * "Kill this, :rb_exhaust:: [Reaction] — [Add] :rb_rune_rainbow:." (Abilities
 * that add resources can't be reacted to.)
 */
export const GOLD_BUFF: CardScript = {
  name: "Gold // Buff",
  abilities: [
    {
      id: "add",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { killSelf: true, exhaustSelf: true },
      effect: { kind: "add", power: ["A"] },
    },
  ],
};
