import type { CardScript } from "../schema";

/** "I can't move to base." */
export const DETERMINED_SENTRY: CardScript = {
  name: "Determined Sentry",
  abilities: [
    {
      id: "noBase",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "restriction", action: "moveToBase" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
