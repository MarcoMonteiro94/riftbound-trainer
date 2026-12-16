import type { CardScript } from "../schema";

/**
 * "[chaos], [E]: Return a friendly unit to its owner's hand. You may play a
 * unit with less Might than that unit had, ignoring its cost."
 *
 * The returned card is read in hand, where Might is its printed Might (710–711):
 * buffs and Equipment on the returned unit are not remembered (conservative).
 */
export const TRANSPOSITIONIST: CardScript = {
  name: "Transpositionist",
  abilities: [
    {
      id: "returnThenPlaySmaller",
      kind: "activated",
      cost: { power: ["chaos"], exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "returnToHand", target: { bound: "unit" }, bind: "returned" },
          {
            kind: "may",
            step: {
              kind: "playCardFrom",
              from: "hand",
              filter: {
                type: "unit",
                mightVsBound: { op: "lt", bound: { bound: "returned" } },
              },
              cost: { ignore: { all: true } },
            },
          },
        ],
      },
    },
  ],
};
