import type { CardScript } from "../schema";

/**
 * "You may discard 1 as an additional cost to play me. When you play me, if
 * you paid the additional cost, play a 0 Might Shadow Clone unit token. (It
 * has \"When I attack, you may banish a unit from your trash. If you do, give
 * me [Assault 4] this turn.\")"
 */
export const ZED_FROM_THE_SHADOWS: CardScript = {
  name: "Zed - From the Shadows",
  abilities: [
    {
      id: "onPlayPaidPlayShadowClone",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "ifYouDid",
        additional: "discard",
        then: { kind: "playToken", token: "Shadow Clone", count: 1, location: "chosen" },
      },
    },
  ],
  additionalCosts: [{ id: "discard", optional: true, cost: { discard: { count: 1 } } }],
};
