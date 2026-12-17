import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_chaos: (:rb_rune_chaos:: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: When I conquer, discard 1, then draw 1.
export const DORANS_RING: CardScript = {
  name: "Doran's Ring",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["chaos"] } }],
  effectText: [
    {
      id: "attachedConquerLoot",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "discard", amount: 1 },
          { kind: "draw", amount: 1 },
        ],
      },
    },
  ],
};
