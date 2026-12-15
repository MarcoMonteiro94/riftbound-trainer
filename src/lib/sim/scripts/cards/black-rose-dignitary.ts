import type { CardScript } from "../schema";

/** "[Assault]. [Deathknell][>] Channel 1 rune exhausted." */
export const BLACK_ROSE_DIGNITARY: CardScript = {
  name: "Black Rose Dignitary",
  abilities: [],
  keywords: [
    { id: "assault" },
    {
      id: "deathknell",
      ability: {
        id: "deathknellChannel",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: { kind: "channel", amount: 1, exhausted: true },
      },
    },
  ],
};
