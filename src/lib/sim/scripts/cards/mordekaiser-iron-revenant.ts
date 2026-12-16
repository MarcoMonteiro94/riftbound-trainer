import type { CardScript } from "../schema";

/**
 * "[Reaction] Banish a unit or gear from your trash, [E]: [Add]: [A]. Spend
 * this Power only to play units or gear."
 */
export const MORDEKAISER_IRON_REVENANT: CardScript = {
  name: "Mordekaiser - Iron Revenant",
  abilities: [
    {
      id: "banishFromTrashAddPower",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: {
        banish: {
          count: 1,
          filter: { type: ["unit", "gear"], zone: "trash", owner: "friendly" },
        },
        exhaustSelf: true,
      },
      effect: { kind: "add", universal: 1, spendOnly: "unitsOrGear" },
    },
  ],
};
