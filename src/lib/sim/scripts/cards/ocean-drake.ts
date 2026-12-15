import type { CardScript } from "../schema";
import { PLAY_TO_OPEN_BATTLEFIELD } from "./play-to-open-battlefield";

/**
 * "You may play me to an open battlefield. When you play me, you may return a
 * non-Dragon unit to its owner's hand."
 */
export const OCEAN_DRAKE: CardScript = {
  name: "Ocean Drake",
  abilities: [
    PLAY_TO_OPEN_BATTLEFIELD,
    {
      id: "onPlayMayBounceNonDragon",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", not: { tags: ["Dragon"] } },
              count: { exact: 1 },
              bind: "unit",
            },
            { kind: "returnToHand", target: { bound: "unit" } },
          ],
        },
      },
    },
  ],
};
