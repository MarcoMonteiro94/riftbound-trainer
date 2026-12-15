import type { CardScript } from "../schema";

/**
 * "When you play me, choose an opponent. They reveal their hand. You may pay
 * 2 XP to choose a card from their hand. If you do, they discard that card and
 * draw 1."
 */
export const INSIGHTFUL_INVESTIGATOR: CardScript = {
  name: "Insightful Investigator",
  abilities: [
    {
      id: "onPlayDiscardAndDraw",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choosePlayer", among: "opponent", bind: "opp" },
          { kind: "revealHand", who: { boundPlayer: { bound: "opp" } }, bind: "hand" },
          {
            kind: "payToDo",
            cost: { spendXp: 2 },
            step: {
              kind: "sequence",
              steps: [
                {
                  kind: "chooseFromHand",
                  who: { boundPlayer: { bound: "opp" } },
                  filter: { in: { bound: "hand" } },
                  count: { exact: 1 },
                  bind: "chosen",
                },
                {
                  kind: "discard",
                  who: { boundPlayer: { bound: "opp" } },
                  target: { bound: "chosen" },
                },
                { kind: "draw", who: { boundPlayer: { bound: "opp" } }, amount: 1 },
              ],
            },
          },
        ],
      },
    },
  ],
};
