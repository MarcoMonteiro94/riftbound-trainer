import type { CardScript } from "../schema";

/**
 * "[Hidden]. If a friendly unit would die, kill this instead. Heal that unit,
 * exhaust it, and recall it." (errata, #1405)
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
        { kind: "heal", target: { bound: "event" } },
        { kind: "recall", target: { bound: "event" } },
        { kind: "exhaust", target: { bound: "event" } },
      ],
    },
  ],
  keywords: [{ id: "hidden" }],
};
