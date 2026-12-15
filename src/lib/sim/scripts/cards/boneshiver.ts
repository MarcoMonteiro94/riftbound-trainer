import type { CardScript } from "../schema";

/** "[Equip] [1][body]." */
export const BONESHIVER: CardScript = {
  name: "Boneshiver",
  abilities: [],
  keywords: [{ id: "equip", value: { energy: 1, power: ["body"] } }],
};
