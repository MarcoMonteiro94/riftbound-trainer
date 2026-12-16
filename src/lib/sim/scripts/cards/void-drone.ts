import type { CardScript } from "../schema";

/** "I cost :rb_energy_2: less to play from anywhere other than your hand." */
export const VOID_DRONE: CardScript = {
  name: "Void Drone",
  abilities: [
    {
      id: "costsLessOutsideHand",
      kind: "passive",
      condition: { kind: "playOrigin", origin: "hand", different: true },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", discount: { amount: 2 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
