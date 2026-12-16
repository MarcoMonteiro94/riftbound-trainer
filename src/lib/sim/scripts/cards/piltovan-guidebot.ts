import type { CardScript } from "../schema";

/**
 * "When you play a card, you may have my base Might become equal to that
 * card's Energy cost this turn." A Delayed Passive this turn sets the base
 * Might to the printed Energy cost captured when the trigger resolves.
 */
export const PILTOVAN_GUIDEBOT: CardScript = {
  name: "Piltovan Guidebot",
  abilities: [
    {
      id: "onPlayCardBaseMightFromCost",
      kind: "triggered",
      trigger: { event: "cardPlayed", player: "you" },
      effect: {
        kind: "may",
        step: {
          kind: "createDelayed",
          delayed: {
            window: { duration: "thisTurn" },
            ability: {
              id: "baseMightFromCost",
              kind: "passive",
              effects: [
                {
                  affects: "self",
                  op: {
                    kind: "setBaseMight",
                    value: { costOf: { bound: "it" }, part: "energy" },
                  },
                  duration: "thisTurn",
                },
              ],
            },
          },
        },
      },
    },
  ],
};
