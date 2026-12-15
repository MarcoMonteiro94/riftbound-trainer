import type { CardScript } from "../schema";

/** "[Equip] :rb_energy_1::rb_rune_fury:." */
export const BLIGHTED_BATTLEAXE: CardScript = {
  name: "Blighted Battleaxe",
  abilities: [],
  keywords: [{ id: "equip", value: { energy: 1, power: ["fury"] } }],
};
