import type { CardScript } from "../schema";

/**
 * "When you play me, you may kill a friendly gear. If you do, you may play a
 * gear with Energy cost no more than [7] from hand this turn, ignoring its
 * Energy cost. (You must still pay its Power cost.)"
 *
 * The delayed passive for this turn discounts only gear cards played from the
 * hand whose printed Energy cost is 7 or less (`playedFrom: "hand"`).
 */
export const JAYCE_MAN_OF_PROGRESS: CardScript = {
  name: "Jayce - Man of Progress",
  abilities: [
    {
      id: "onPlayKillGearCheaperGear",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "gear", controller: "friendly" },
              count: { exact: 1 },
              bind: "gear",
            },
            { kind: "kill", target: { bound: "gear" } },
            {
              kind: "if",
              condition: { kind: "bound", bound: "gear" },
              then: {
                kind: "createDelayed",
                delayed: {
                  window: { duration: "thisTurn" },
                  ability: {
                    id: "playGearIgnoringEnergy",
                    kind: "passive",
                    effects: [
                      {
                        affects: { player: "you" },
                        op: {
                          kind: "modifyCost",
                          ignore: { energy: true },
                          onlyCards: {
                            type: "gear",
                            cost: { op: "lte", value: 7 },
                            playedFrom: "hand",
                          },
                        },
                        duration: "thisTurn",
                      },
                    ],
                  },
                },
              },
            },
          ],
        },
      },
    },
  ],
};
