import type { CardScript } from "../schema";

/**
 * "During showdowns here, cards with [Reaction] cost :rb_rune_rainbow: more to
 * play. (Hidden cards have [Reaction].)" The modifier applies to both players'
 * cards on the chain: printed [Reaction] cards, and Hidden cards played from a
 * Facedown Zone (811.1.b), which count as [Reaction] there.
 */
const REACTION_CARDS = {
  zone: "chain",
  anyOf: [{ keyword: "reaction" }, { keyword: "hidden", playedFrom: "facedown" }],
} as const;

export const MYSTIC_VORTEX: CardScript = {
  name: "Mystic Vortex",
  abilities: [
    {
      id: "showdownReactionCostsMore",
      kind: "passive",
      condition: {
        kind: "source",
        filter: { type: "battlefield", inShowdown: true },
      },
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            onlyCards: REACTION_CARDS,
            increase: { power: ["A"] },
          },
          duration: "whileSourceOnBoard",
        },
        {
          affects: { player: "opponent" },
          op: {
            kind: "modifyCost",
            onlyCards: REACTION_CARDS,
            increase: { power: ["A"] },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
