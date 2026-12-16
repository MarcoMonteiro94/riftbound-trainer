import type { CardScript } from "../schema";

/**
 * "The first time a player plays a non-token unit here each turn, they may
 * move another unit they control here to its base." The trigger counts each
 * player's first such play separately; the event player acts for their own
 * units.
 */
export const STAR_SPRING: CardScript = {
  name: "Star Spring",
  abilities: [
    {
      id: "firstUnitPlayedHereMayMoveAnother",
      kind: "triggered",
      limit: { per: "turn", times: 1, perPlayer: true },
      actor: "eventPlayer",
      optional: true,
      trigger: { event: "cardPlayed", filter: { type: "unit", token: false }, here: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              type: "unit",
              controller: "friendly",
              location: "here",
              not: { in: { bound: "it" } },
            },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "move", units: { bound: "unit" }, to: { baseOf: { bound: "unit" } } },
        ],
      },
    },
  ],
};
