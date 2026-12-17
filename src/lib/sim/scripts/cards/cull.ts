import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_chaos:." */
// Effect Text (136) da unidade equipada: When I conquer, play a Gold gear token exhausted.
export const CULL: CardScript = {
  name: "Cull",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["chaos"] } }],
  effectText: [
    {
      id: "attachedConquerGold",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    },
  ],
};
