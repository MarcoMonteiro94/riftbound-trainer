import type { CardScript } from "../schema";

/** ":rb_exhaust:: [Reaction] — [Add] :rb_energy_1:." */
export const ENERGY_CONDUIT: CardScript = {
  name: "Energy Conduit",
  abilities: [
    {
      id: "addEnergy",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", energy: 1 },
    },
  ],
};
