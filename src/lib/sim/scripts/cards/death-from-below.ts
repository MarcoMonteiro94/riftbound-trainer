import type { CardScript } from "../schema";

/**
 * "[Action]. Kill a unit at a battlefield. Then, if it had 3 Might or less, do
 * this: You may play this from your trash for [A]." (errata, #1405). The kill
 * is mandatory; the replay is a Reflexive Trigger (388): its "you may" is
 * answered as it is put on the Chain (388.4), with the card already in the
 * Trash, and it gives no permission for later.
 */
export const DEATH_FROM_BELOW: CardScript = {
  name: "Death from Below",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "if",
        condition: {
          kind: "count",
          filter: { type: "unit", in: { bound: "unit" }, might: { op: "lte", value: 3 } },
          compare: { op: "gte", value: 1 },
        },
        then: {
          kind: "sequence",
          steps: [
            { kind: "kill", target: { bound: "unit" } },
            {
              kind: "doThis",
              may: true,
              step: {
                kind: "playCardFrom",
                from: "trash",
                filter: { self: true },
                cost: { replaceBase: { power: ["A"] } },
              },
            },
          ],
        },
        else: { kind: "kill", target: { bound: "unit" } },
      },
    ],
  },
};
