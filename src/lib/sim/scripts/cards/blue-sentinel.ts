import type { CardScript } from "../schema";

/**
 * "[Shield 2]. Your hold effects for holding here trigger an additional time.
 * When I hold, [Add] :rb_rune_rainbow: at the start of your next Main Phase."
 */
export const BLUE_SENTINEL: CardScript = {
  name: "Blue Sentinel",
  abilities: [
    {
      id: "extraHoldTrigger",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "additionalTrigger", event: "scored", method: "hold", at: "here" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "onHoldAddNextMain",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "addRainbowNextMain",
            kind: "triggered",
            trigger: { event: "phaseStarted", phase: "main", player: "you" },
            effect: { kind: "add", power: ["A"] },
          },
        },
      },
    },
  ],
  keywords: [{ id: "shield", value: 2 }],
};
