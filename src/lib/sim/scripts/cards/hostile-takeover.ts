import type { CardScript } from "../schema";

/**
 * "[Hidden]. Take control of an enemy unit at a battlefield. Ready it. Lose
 * control of that unit and recall it at end of turn." Control lasts this turn
 * (`gainControl` duration `thisTurn`); the delayed trigger recalls it in the
 * Ending Step.
 */
export const HOSTILE_TAKEOVER: CardScript = {
  name: "Hostile Takeover",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "gainControl", target: { bound: "target" }, duration: "thisTurn" },
      { kind: "ready", target: { bound: "target" } },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "recallAtEnd",
            kind: "triggered",
            trigger: { event: "stepStarted", step: "ending" },
            effect: { kind: "recall", target: { bound: "target" } },
          },
        },
      },
    ],
  },
};
