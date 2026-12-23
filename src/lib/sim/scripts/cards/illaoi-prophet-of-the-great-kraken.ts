import type { CardScript } from "../schema";

/**
 * "When you play me or when I score, play a 1 Energy 1 Might Tentacle unit
 * token from Bilgewater. I have +1 :rb_might: for each token unit you
 * control."
 */
export const ILLAOI_PROPHET_OF_THE_GREAT_KRAKEN: CardScript = {
  name: "Illaoi - Prophet of the Great Kraken",
  abilities: [
    {
      id: "onPlayTentacle",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Tentacle", count: 1, location: "chosen" },
    },
    {
      id: "onScoreTentacle",
      kind: "triggered",
      trigger: { event: "scored", filter: { self: true } },
      effect: { kind: "playToken", token: "Tentacle", count: 1, location: "chosen" },
    },
    {
      id: "mightPerTokenUnit",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyMight",
            amount: { countOf: { type: "unit", controller: "friendly", token: true } },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
