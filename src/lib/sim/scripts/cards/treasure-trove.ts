import type { CardScript } from "../schema";

/**
 * "When this leaves the board, draw 1 and channel 1 rune exhausted."
 * ":rb_rune_chaos:, :rb_exhaust:: Kill this."
 */
export const TREASURE_TROVE: CardScript = {
  name: "Treasure Trove",
  abilities: [
    {
      id: "onLeaveBoard",
      kind: "triggered",
      trigger: { event: "leftBoard", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "draw", amount: 1 },
          { kind: "channel", amount: 1, exhausted: true },
        ],
      },
    },
    {
      id: "killSelf",
      kind: "activated",
      cost: { power: ["chaos"], exhaustSelf: true },
      effect: { kind: "kill", target: "self" },
    },
  ],
};
