import type { CardScript } from "../schema";

/**
 * "[Hidden]. The next time a friendly unit would die, kill this instead. Recall
 * that unit exhausted."
 */
export const ZHONYAS_HOURGLASS: CardScript = {
  name: "Zhonya's Hourglass",
  abilities: [
    {
      id: "killThisInstead",
      kind: "replacement",
      event: "kill",
      filter: { type: "unit", controller: "friendly" },
      mode: "instead",
      replaceWith: [
        { kind: "kill", target: "self" },
        { kind: "recall", target: { bound: "event" } },
        { kind: "exhaust", target: { bound: "event" } },
      ],
    },
  ],
  keywords: [{ id: "hidden" }],
};
