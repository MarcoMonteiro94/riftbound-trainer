import type { CardScript } from "../schema";

/**
 * "[Hidden]. When you play me from face down, you may empower something here.
 * Disempower it at end of turn."
 */
export const TORNADO_WARRIOR: CardScript = {
  name: "Tornado Warrior",
  abilities: [
    {
      id: "onPlayFromFacedownEmpowerHere",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "playOrigin", origin: "facedown" },
      },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: ["unit", "gear"], location: "here" },
              count: { exact: 1 },
              bind: "chosen",
            },
            { kind: "empower", target: { bound: "chosen" } },
            {
              kind: "createDelayed",
              delayed: {
                window: { duration: "thisTurn" },
                ability: {
                  id: "disempowerAtEndOfTurn",
                  kind: "triggered",
                  trigger: { event: "stepStarted", step: "ending" },
                  effect: { kind: "disempower", target: { bound: "chosen" } },
                },
              },
            },
          ],
        },
      },
    },
  ],
  keywords: [{ id: "hidden" }],
};
