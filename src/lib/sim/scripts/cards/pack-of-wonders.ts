import type { CardScript } from "../schema";

/**
 * ":rb_exhaust:: Return another friendly gear, unit, or [Hidden] card to its
 * owner's hand." The target is one choice among the union: `anyOf` lets a
 * facedown Hidden card match its own branch despite its printed type.
 */
export const PACK_OF_WONDERS: CardScript = {
  name: "Pack of Wonders",
  abilities: [
    {
      id: "returnFriendly",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              anyOf: [
                { type: ["gear", "unit"], controller: "friendly", self: false },
                {
                  zone: "facedown",
                  controller: "friendly",
                  keyword: "hidden",
                  self: false,
                },
              ],
            },
            count: { exact: 1 },
            bind: "card",
          },
          { kind: "returnToHand", target: { bound: "card" } },
        ],
      },
    },
  ],
};
