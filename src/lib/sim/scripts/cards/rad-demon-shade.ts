import type { CardScript } from "../schema";

/**
 * "[Hidden]. Choose a friendly unit, then choose one — Move it to an open
 * battlefield. / Give it [Ganking] this turn if there are no open
 * battlefields."
 */
export const DEMON_SHADE: CardScript = {
  name: "Demon Shade",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "chooseMode",
        count: 1,
        modes: [
          {
            kind: "move",
            units: { bound: "unit" },
            to: "chosen",
            filter: { type: "battlefield", battlefieldStatus: "open" },
          },
          {
            kind: "if",
            condition: {
              kind: "count",
              filter: { type: "battlefield", battlefieldStatus: "open" },
              compare: { op: "eq", value: 0 },
            },
            then: {
              kind: "grantKeyword",
              target: { bound: "unit" },
              keyword: "ganking",
              duration: "thisTurn",
            },
          },
        ],
      },
    ],
  },
};
