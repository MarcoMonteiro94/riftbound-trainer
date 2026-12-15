import type { CardScript } from "../schema";

/**
 * "[Assault]. [Deathknell][>] Draw 1. If it's your Beginning Phase, draw 2 instead."
 * The phase and its Turn Player are read when the Deathknell resolves.
 */
export const LEBLANC_FRAGMENTED: CardScript = {
  name: "LeBlanc - Fragmented",
  abilities: [],
  keywords: [
    { id: "assault" },
    {
      id: "deathknell",
      ability: {
        id: "deathknellDraw",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: {
          kind: "if",
          condition: { kind: "phase", phase: "beginning", whose: "you" },
          then: { kind: "draw", amount: 2 },
          else: { kind: "draw", amount: 1 },
        },
      },
    },
  ],
};
