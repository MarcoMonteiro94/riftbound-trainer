import type { CardScript } from "../schema";

/**
 * "[Disarm]. While I'm in a showdown, your spells have [Reaction]."
 */
export const KAI_SA_REBEL: CardScript = {
  name: "Kai'Sa - Rebel",
  abilities: [
    {
      id: "spellsHaveReactionInShowdown",
      kind: "passive",
      condition: { kind: "source", filter: { inShowdown: true } },
      effects: [
        {
          affects: { type: "spell", controller: "friendly", zone: "hand" },
          op: { kind: "grantKeyword", keyword: { id: "reaction" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "disarm" }],
};
