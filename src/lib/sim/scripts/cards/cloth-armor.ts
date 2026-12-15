import type { CardScript } from "../schema";

/** "[Quick-Draw]. [Equip] [mind]." */
export const CLOTH_ARMOR: CardScript = {
  name: "Cloth Armor",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["mind"] } }],
};
