import type { CardScript } from "../schema";

/** "[Equip] [order]." */
export const SACRED_SHEARS: CardScript = {
  name: "Sacred Shears",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["order"] } }],
};
