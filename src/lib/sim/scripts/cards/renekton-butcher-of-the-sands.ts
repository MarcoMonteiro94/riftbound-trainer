import type { CardScript } from "../schema";

/**
 * "[Reaction][>] :rb_rune_rainbow::rb_rune_rainbow:, :rb_exhaust:: [Add]
 * :rb_energy_2:. Spend this Energy only to play units or activated abilities
 * of units."
 */
export const RENEKTON_BUTCHER_OF_THE_SANDS: CardScript = {
  name: "Renekton - Butcher of the Sands",
  abilities: [
    {
      id: "addEnergyForUnits",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { power: ["A", "A"], exhaustSelf: true },
      effect: { kind: "add", energy: 2, spendOnly: "unitsOrUnitAbilities" },
    },
  ],
};
