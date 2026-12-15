import type { CardScript } from "../schema";

/**
 * "[Temporary] (Kill this at the start of its controller's Beginning Phase,
 * before scoring.) Friendly units have [Deflect]."
 */
export const PETRICITE_MONUMENT: CardScript = {
  name: "Petricite Monument",
  abilities: [
    {
      id: "friendlyUnitsDeflect",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "friendly" },
          op: { kind: "grantKeyword", keyword: { id: "deflect" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "temporary" }],
};
