import type { CardScript } from "../schema";

/** "While I'm [Mighty], I have [Deflect], [Ganking], and [Shield]." */
export const FIORA_VICTORIOUS: CardScript = {
  name: "Fiora - Victorious",
  abilities: [
    {
      id: "mightyKeywords",
      kind: "passive",
      condition: { kind: "source", filter: { mighty: true } },
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "deflect" } },
          duration: "whileSourceOnBoard",
        },
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "ganking" } },
          duration: "whileSourceOnBoard",
        },
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "shield" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
