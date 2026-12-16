import type { CardScript } from "../schema";

/**
 * "[Reaction][>] :rb_exhaust:: [Add] :rb_energy_1:. Spend this Energy only
 * during showdowns."
 */
export const DIANA_SCORN_OF_THE_MOON: CardScript = {
  name: "Diana - Scorn of the Moon",
  abilities: [
    {
      id: "addEnergyForShowdowns",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", energy: 1, spendOnly: "showdowns" },
    },
  ],
};
