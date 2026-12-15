import type { CardScript } from "../schema";

/**
 * "[Deflect]. While I'm at a battlefield, your other units here have [Deflect]."
 */
export const ALLAY_EAGER_ADMIRER: CardScript = {
  name: "Allay, Eager Admirer",
  abilities: [
    {
      id: "grantDeflectHere",
      kind: "passive",
      condition: { kind: "source", filter: { location: "battlefield" } },
      effects: [
        {
          affects: {
            type: "unit",
            controller: "friendly",
            location: "here",
            not: { self: true },
          },
          op: { kind: "grantKeyword", keyword: { id: "deflect" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "deflect" }],
};
