import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_body: (:rb_rune_body:: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: When I hold, score 1 point.
export const TRINITY_FORCE: CardScript = {
  name: "Trinity Force",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["body"] } }],
  effectText: [
    {
      id: "attachedHoldScore",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "gainPoint", amount: 1 },
    },
  ],
};
