import type { CardScript } from "../schema";

/** "When you play me, stun a unit." */
export const SOLARI_SHIELDBEARER: CardScript = {
  name: "Solari Shieldbearer",
  abilities: [
    {
      id: "onPlayStun",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "stun", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
