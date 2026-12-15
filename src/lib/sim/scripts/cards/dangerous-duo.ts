import type { CardScript } from "../schema";

/** "[Legion] — When you play me, give a unit +2 Might this turn." Legion is the dependent keyword (812). */
export const DANGEROUS_DUO: CardScript = {
  name: "Dangerous Duo",
  abilities: [],
  keywords: [
    {
      id: "legion",
      ability: {
        id: "legionBuff",
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
            { kind: "giveMight", target: { bound: "unit" }, amount: 2, duration: "thisTurn" },
          ],
        },
      },
    },
  ],
};
