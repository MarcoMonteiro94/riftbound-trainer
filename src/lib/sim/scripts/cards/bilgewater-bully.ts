import type { CardScript } from "../schema";

/** "While I'm buffed, I have [Ganking]." */
export const BILGEWATER_BULLY: CardScript = {
  name: "Bilgewater Bully",
  abilities: [
    {
      id: "buffedGanking",
      kind: "passive",
      condition: { kind: "source", filter: { buffed: true } },
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "ganking" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
