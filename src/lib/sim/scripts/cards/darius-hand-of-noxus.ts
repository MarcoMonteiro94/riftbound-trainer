import type { CardScript } from "../schema";

/** ":rb_exhaust:: [Reaction], [Legion] — [Add] :rb_energy_1:." */
export const DARIUS_HAND_OF_NOXUS: CardScript = {
  name: "Darius - Hand of Noxus",
  abilities: [
    {
      id: "addEnergy",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      condition: { kind: "youPlayedAnotherCardThisTurn" },
      cost: { exhaustSelf: true },
      effect: { kind: "add", energy: 1 },
    },
  ],
};
