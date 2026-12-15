import type { CardScript } from "../schema";

/**
 * "[Unique]. [Equip] :rb_rune_rainbow:. When you play this, ready your units."
 */
export const SHURELYAS_REQUIEM: CardScript = {
  name: "Shurelya's Requiem",
  abilities: [
    {
      id: "onPlayReadyUnits",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "ready", target: { type: "unit", controller: "friendly" } },
    },
  ],
  keywords: [{ id: "unique" }, { id: "equip", value: { power: ["A"] } }],
};
