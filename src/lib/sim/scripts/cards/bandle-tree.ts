import type { CardScript } from "../schema";

/** "You may hide an additional card here." */
export const BANDLE_TREE: CardScript = {
  name: "Bandle Tree",
  abilities: [
    {
      id: "extraHide",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "hideLimit", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
