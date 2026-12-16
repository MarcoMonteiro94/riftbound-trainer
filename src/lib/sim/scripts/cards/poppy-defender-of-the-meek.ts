import type { CardScript } from "../schema";

/**
 * "You may spend 3 XP as an additional cost to play me. If you do, I cost [3] less.
 * [Ambush]. [Tank]."
 */
export const POPPY_DEFENDER_OF_THE_MEEK: CardScript = {
  name: "Poppy - Defender of the Meek",
  abilities: [],
  keywords: [{ id: "ambush" }, { id: "tank" }],
  additionalCosts: [
    {
      id: "xp",
      optional: true,
      cost: { spendXp: 3 },
      paid: [{ discount: { amount: 3 } }],
    },
  ],
};
