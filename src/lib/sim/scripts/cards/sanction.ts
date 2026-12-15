import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose one —
 * • Empower a unit. Disempower it at end of turn.
 * • Disempower a unit that's [Empowered]. Empower it at end of turn."
 *
 * The "at end of turn" part is a Delayed Trigger on the Ending Step (317.1.a),
 * lasting this turn and keeping the chosen unit bound (391.2).
 */
export const SANCTION: CardScript = {
  name: "Sanction",
  abilities: [],
  effect: {
    kind: "chooseMode",
    count: 1,
    modes: [
      {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "empower", target: { bound: "unit" } },
          {
            kind: "createDelayed",
            delayed: {
              window: { duration: "thisTurn" },
              ability: {
                id: "disempowerAtEnd",
                kind: "triggered",
                trigger: { event: "stepStarted", step: "ending" },
                effect: { kind: "disempower", target: { bound: "unit" } },
              },
            },
          },
        ],
      },
      {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", empowered: true },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "disempower", target: { bound: "unit" } },
          {
            kind: "createDelayed",
            delayed: {
              window: { duration: "thisTurn" },
              ability: {
                id: "empowerAtEnd",
                kind: "triggered",
                trigger: { event: "stepStarted", step: "ending" },
                effect: { kind: "empower", target: { bound: "unit" } },
              },
            },
          },
        ],
      },
    ],
  },
};
