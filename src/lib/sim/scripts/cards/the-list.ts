import type { CardScript } from "../schema";

/**
 * "As you play this, name a tag. (For example, Miss Fortune, Demacia, and Poro
 * are tags.) [E]: Give a unit with the named tag -2 Might this turn."
 *
 * The named tag is stored on The List (`namedTag`, public) and the activated
 * ability targets only units whose effective tags include it (`namedTag` filter).
 */
export const THE_LIST: CardScript = {
  name: "The List",
  abilities: [
    {
      id: "giveNamedTagMinus2",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", namedTag: true },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "giveMight", target: { bound: "unit" }, amount: -2, duration: "thisTurn" },
        ],
      },
    },
  ],
  asPlayed: {
    kind: "chooseName",
    among: "tag",
    bind: "tag",
    persist: "namedTag",
  },
};
