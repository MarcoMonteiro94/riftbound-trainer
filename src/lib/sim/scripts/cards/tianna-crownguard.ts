import type { CardScript } from "../schema";

/** "[Deflect]. While I'm at a battlefield, opponents can't gain points." (errata, #1405) */
export const TIANNA_CROWNGUARD: CardScript = {
  name: "Tianna Crownguard",
  keywords: [{ id: "deflect" }],
  abilities: [
    {
      id: "noOpponentPoints",
      kind: "passive",
      condition: { kind: "source", filter: { location: "battlefield" } },
      effects: [
        {
          affects: { player: "opponent" },
          op: { kind: "restriction", action: "gainPoints" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
