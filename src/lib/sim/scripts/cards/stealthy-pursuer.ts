import type { CardScript } from "../schema";

/**
 * "When a friendly unit moves from my location, I may be moved with it."
 * `fromHere` filters the `unitMoved` trigger to Moves that start at this
 * unit's Location; `eventLocation: "to"` is that Move's destination.
 */
export const STEALTHY_PURSUER: CardScript = {
  name: "Stealthy Pursuer",
  abilities: [
    {
      id: "movedWithFriendly",
      kind: "triggered",
      trigger: {
        event: "unitMoved",
        fromHere: true,
        filter: {
          type: "unit",
          controller: "friendly",
          not: { self: true },
        },
      },
      effect: {
        kind: "may",
        step: {
          kind: "move",
          units: "self",
          to: { eventLocation: "to" },
        },
      },
    },
  ],
};
