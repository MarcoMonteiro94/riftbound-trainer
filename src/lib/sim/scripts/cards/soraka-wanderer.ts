import type { CardScript } from "../schema";

/**
 * "I must be assigned combat damage last. If another unit you control here
 * would die, if it has less Might than me, instead heal it, exhaust it, and
 * recall it."
 */
export const SORAKA_WANDERER: CardScript = {
  name: "Soraka - Wanderer",
  abilities: [
    {
      id: "assignedLast",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "assignedLast" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "saveWeakerFriendlyUnit",
      kind: "replacement",
      event: "kill",
      filter: {
        type: "unit",
        controller: "friendly",
        location: "here",
        not: { self: true },
      },
      condition: { kind: "boundMightBelowSource", bound: "event" },
      mode: "instead",
      replaceWith: [
        { kind: "heal", target: { bound: "event" } },
        { kind: "exhaust", target: { bound: "event" } },
        { kind: "recall", target: { bound: "event" } },
      ],
    },
  ],
};
