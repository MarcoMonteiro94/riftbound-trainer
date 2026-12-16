import type { CardScript } from "../schema";

/** "Your [Deathknell] effects trigger an additional time." */
export const KARTHUS_ETERNAL: CardScript = {
  name: "Karthus - Eternal",
  abilities: [
    {
      id: "extraDeathknell",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "additionalTrigger", keyword: "deathknell" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
