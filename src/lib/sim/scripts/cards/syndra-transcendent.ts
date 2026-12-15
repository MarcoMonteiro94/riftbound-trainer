import type { CardScript } from "../schema";

/**
 * "While I'm in a showdown, your spells have [Repeat] :rb_energy_2::rb_rune_chaos:."
 * The condition reads the ongoing Showdown's battlefield (not only a Combat),
 * and the Repeat applies to the controller's spells on the Chain as they are
 * played, from the hand or anywhere else (#412).
 */
export const SYNDRA_TRANSCENDENT: CardScript = {
  name: "Syndra - Transcendent",
  abilities: [
    {
      id: "showdownRepeat",
      kind: "passive",
      condition: { kind: "source", filter: { inShowdown: true } },
      effects: [
        {
          affects: { type: "spell", controller: "friendly", zone: "chain" },
          op: {
            kind: "grantKeyword",
            keyword: { id: "repeat", value: { energy: 2, power: ["chaos"] } },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
