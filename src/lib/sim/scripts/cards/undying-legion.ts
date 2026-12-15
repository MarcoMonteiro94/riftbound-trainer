import type { CardScript } from "../schema";

/**
 * "[Legion][>] You may play me from your trash for :rb_energy_3::rb_rune_fury:."
 */
export const UNDYING_LEGION: CardScript = {
  name: "Undying Legion",
  abilities: [],
  keywords: [
    {
      id: "legion",
      ability: {
        id: "playFromTrash",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "permission", fromZone: "trash", types: ["unit"] },
            duration: "whileSourceOnBoard",
          },
          {
            affects: "self",
            op: {
              kind: "modifyCost",
              replaceBase: { energy: 3, power: ["fury"] },
            },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
