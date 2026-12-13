import type { CardScript } from "../schema";

/** "When you play me, return a spell from your trash to your hand." (383.4.a) */
export const ANNIE_STUBBORN: CardScript = {
  name: "Annie - Stubborn",
  abilities: [
    {
      id: "onPlayReturnSpell",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "spell", controller: "friendly", zone: "trash" },
            count: { exact: 1 },
            bind: "spell",
          },
          { kind: "returnToHand", target: { bound: "spell" } },
        ],
      },
    },
  ],
};
