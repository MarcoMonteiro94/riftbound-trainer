import type { CardScript } from "../schema";

/**
 * "When you banish a card you own, empower me. (I become Empowered if I'm not
 * already.) [Action][>] Disempower me, :rb_exhaust:: Discard 1, then draw 1."
 */
export const ZED_MASTER_OF_SHADOWS: CardScript = {
  name: "Zed - Master of Shadows",
  abilities: [
    {
      id: "onBanishOwnEmpower",
      kind: "triggered",
      trigger: { event: "banished", player: "you", filter: { owner: "friendly" } },
      effect: { kind: "empower", target: "self" },
    },
    {
      id: "disempowerDiscardDraw",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { disempowerSelf: true, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "discard", amount: 1 },
          { kind: "draw", amount: 1 },
        ],
      },
    },
  ],
};
