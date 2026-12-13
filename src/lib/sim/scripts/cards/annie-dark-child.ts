import type { CardScript } from "../schema";

/**
 * "At the end of your turn, ready 2 runes." (317.1.a): a trigger on the Ending Step of its
 * controller's turn. Up to 2: with one exhausted rune it still readies that one.
 */
export const ANNIE_DARK_CHILD: CardScript = {
  name: "Annie - Dark Child",
  abilities: [
    {
      id: "endOfTurnReady",
      kind: "triggered",
      trigger: { event: "stepStarted", step: "ending", player: "you" },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "rune", controller: "friendly", exhausted: true },
            count: { upTo: 2 },
            bind: "runes",
          },
          { kind: "ready", target: { bound: "runes" } },
        ],
      },
    },
  ],
};
