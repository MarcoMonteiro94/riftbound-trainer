import type { CardScript } from "../schema";

/** "You ignore [Tank] while assigning combat damage here." */
export const DUNE_SURFER: CardScript = {
  name: "Dune Surfer",
  abilities: [
    {
      id: "ignoreTankHere",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "ignoreTank", at: "here" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
