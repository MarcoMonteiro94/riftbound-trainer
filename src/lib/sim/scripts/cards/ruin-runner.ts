import type { CardScript } from "../schema";

/** "I can't be chosen by enemy spells and abilities." */
export const RUIN_RUNNER: CardScript = {
  name: "Ruin Runner",
  abilities: [
    {
      id: "shroud",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "untargetable", by: "enemy" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
