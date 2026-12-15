import type { CardScript } from "../schema";

/** "[Accelerate]. [Deathknell] — Channel 2 runes exhausted and draw 1." */
export const TASTY_FAEFOLK: CardScript = {
  name: "Tasty Faefolk",
  abilities: [],
  keywords: [
    { id: "accelerate" },
    {
      id: "deathknell",
      ability: {
        id: "deathknellChannelDraw",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "channel", amount: 2, exhausted: true },
            { kind: "draw", amount: 1 },
          ],
        },
      },
    },
  ],
};
