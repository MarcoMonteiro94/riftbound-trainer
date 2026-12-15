import type { CardScript } from "../schema";

/** "[Action] Move a friendly unit and ready it." The destination is chosen on resolution. */
export const RIDE_THE_WIND: CardScript = {
  name: "Ride The Wind",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "move", units: { bound: "unit" }, to: "chosen" },
      { kind: "ready", target: { bound: "unit" } },
    ],
  },
};
