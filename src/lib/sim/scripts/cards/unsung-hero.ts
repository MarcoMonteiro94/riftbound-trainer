import type { CardScript } from "../schema";

/** "[Deathknell] — If I was [Mighty], draw 2." */
export const UNSUNG_HERO: CardScript = {
  name: "Unsung Hero",
  abilities: [],
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellDrawIfMighty",
        kind: "triggered",
        trigger: {
          event: "unitKilled",
          filter: { self: true },
          condition: { kind: "source", filter: { mighty: true } },
        },
        effect: { kind: "draw", amount: 2 },
      },
    },
  ],
};
