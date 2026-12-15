import type { CardScript } from "../schema";

/**
 * "[Quick-Draw]. [Equip] :rb_rune_fury:." Quick-Draw comes from the printed
 * timing keyword and the Equip from the script.
 */
export const LONG_SWORD: CardScript = {
  name: "Long Sword",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["fury"] } }],
};
