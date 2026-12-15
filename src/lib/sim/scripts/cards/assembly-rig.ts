import type { CardScript } from "../schema";

/**
 * "[1][fury], Recycle a unit from your trash, [E]: Play a 3 Might Mech unit
 * token to your base."
 */
export const ASSEMBLY_RIG: CardScript = {
  name: "Assembly Rig",
  abilities: [
    {
      id: "recyclePlayMech",
      kind: "activated",
      cost: {
        energy: 1,
        power: ["fury"],
        exhaustSelf: true,
        recycleFromTrash: { count: 1, filter: { type: "unit" } },
      },
      effect: { kind: "playToken", token: "Mech", count: 1, location: "base" },
    },
  ],
};
