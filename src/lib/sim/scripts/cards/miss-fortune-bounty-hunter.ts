import type { CardScript } from "../schema";

/** ":rb_exhaust:: Give a unit [Ganking] this turn." */
export const MISS_FORTUNE_BOUNTY_HUNTER: CardScript = {
  name: "Miss Fortune - Bounty Hunter",
  abilities: [
    {
      id: "giveGanking",
      kind: "activated",
      cost: { exhaustSelf: true },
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
