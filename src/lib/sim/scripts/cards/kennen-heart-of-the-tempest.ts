import type { CardScript } from "../schema";

/**
 * "When you play a card from anywhere other than your hand, empower me.
 * [Action][>] Disempower me, :rb_exhaust:: Give a unit [Assault 2] this turn."
 */
export const KENNEN_HEART_OF_THE_TEMPEST: CardScript = {
  name: "Kennen - Heart of the Tempest",
  abilities: [
    {
      id: "onPlayFromOutsideHandEmpower",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        condition: { kind: "playOrigin", origin: "hand", different: true },
      },
      effect: { kind: "empower", target: "self" },
    },
    {
      id: "disempowerExhaustGiveAssault",
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { disempowerSelf: true, exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          {
            kind: "grantKeyword",
            target: { bound: "unit" },
            keyword: "assault",
            value: 2,
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
