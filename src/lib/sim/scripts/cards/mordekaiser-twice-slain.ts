import type { CardScript } from "../schema";

/**
 * "[Accelerate]. [Assault 3]. Once each turn, if I would die, you may kill a
 * friendly unit to heal me, exhaust me, and recall me instead."
 */
export const MORDEKAISER_TWICE_SLAIN: CardScript = {
  name: "Mordekaiser - Twice Slain",
  abilities: [
    {
      id: "oncePerTurnKillToSave",
      kind: "replacement",
      event: "kill",
      filter: { self: true },
      limit: { per: "turn", times: 1 },
      mode: "instead",
      may: true,
      cost: {
        kill: {
          count: 1,
          filter: { type: "unit", controller: "friendly", not: { self: true } },
        },
      },
      replaceWith: [
        { kind: "heal", target: { bound: "event" } },
        { kind: "exhaust", target: { bound: "event" } },
        { kind: "recall", target: { bound: "event" } },
      ],
    },
  ],
  keywords: [{ id: "accelerate" }, { id: "assault", value: 3 }],
};
