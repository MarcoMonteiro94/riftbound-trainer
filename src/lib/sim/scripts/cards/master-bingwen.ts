import type { CardScript } from "../schema";

/**
 * "[Weaponmaster] (When you play me, you may [Equip] one of your Equipment to
 * me for :rb_rune_rainbow: less, even if it's already attached.)"
 */
export const MASTER_BINGWEN: CardScript = {
  name: "Master Bingwen",
  abilities: [],
  keywords: [{ id: "weaponmaster" }],
};
