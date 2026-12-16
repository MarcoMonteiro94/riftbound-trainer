import type { CardScript } from "../schema";

/** "Your opponents' [Hidden] cards can't be revealed here." */
export const NOXUS_SABOTEUR: CardScript = {
  name: "Noxus Saboteur",
  abilities: [
    {
      id: "noOpponentHiddenRevealedHere",
      kind: "passive",
      effects: [
        {
          affects: { player: "opponent" },
          op: { kind: "restriction", action: "revealHidden", at: "here" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
