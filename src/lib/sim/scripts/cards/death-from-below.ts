import type { CardScript } from "../schema";

/**
 * "[Action]. Kill a unit at a battlefield. Then, if it had 3 :rb_might: or
 * less, you may play this from your trash for :rb_rune_rainbow:."
 *
 * The kill is mandatory; the permission to play it from the Trash is granted
 * to the card itself when the killed unit's Might was 3 or less (#412). It
 * follows the card to the new object in the Trash when the spell resolves.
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
            { kind: "grantPlayFrom", fromZone: "trash", cost: { power: ["A"] } },
          ],
        },
        else: { kind: "kill", target: { bound: "unit" } },
      },
    ],
  },
};
