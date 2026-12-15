import type { CardScript } from "../schema";

/** "When I conquer, you may kill a gear. If you do, buff me." */
export const ADAPTATRON: CardScript = {
  name: "Adaptatron",
  abilities: [
    {
      id: "onConquerKillGearBuff",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "may",
            step: {
              kind: "sequence",
              steps: [
                { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
                { kind: "kill", target: { bound: "gear" } },
              ],
            },
          },
          { kind: "ifYouDid", then: { kind: "buff", target: "self" } },
        ],
      },
    },
  ],
};
