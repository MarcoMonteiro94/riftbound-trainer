import type { CardScript } from "../schema";

/** "[Equip] — :rb_rune_chaos:, Recycle 2 cards from your trash." */
// Effect Text (136) da unidade equipada: When I conquer or hold, you may play a unit from your trash. (You still pay its costs.)
export const LAST_RITES: CardScript = {
  name: "Last Rites",
  abilities: [],
  keywords: [
    {
      id: "equip",
      value: { power: ["chaos"], recycleFromTrash: { count: 2 } },
    },
  ],
  effectText: [
    {
      id: "attachedConquerPlayUnit",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "playCardFrom",
          from: "trash",
          filter: { type: "unit", controller: "friendly" },
        },
      },
    },
    {
      id: "attachedHoldPlayUnit",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "playCardFrom",
          from: "trash",
          filter: { type: "unit", controller: "friendly" },
        },
      },
    },
  ],
};
