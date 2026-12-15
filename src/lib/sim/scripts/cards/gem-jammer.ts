import type { CardScript } from "../schema";

/** "When you play me, give a unit [Ganking] this turn." */
export const GEM_JAMMER: CardScript = {
  name: "Gem Jammer",
  abilities: [
    {
      id: "onPlayGiveGanking",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          {
            kind: "grantKeyword",
            target: { bound: "unit" },
            keyword: "ganking",
            duration: "thisTurn",
          },
        ],
      },
    },
  ],
};
