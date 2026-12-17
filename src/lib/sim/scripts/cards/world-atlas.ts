import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_mind: (:rb_rune_mind:: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: When I hold, play two Gold gear tokens exhausted.
export const WORLD_ATLAS: CardScript = {
  name: "World Atlas",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["mind"] } }],
  effectText: [
    {
      id: "attachedHoldGold",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "playToken", token: "Gold", count: 2, location: "base", exhausted: true },
    },
  ],
};
