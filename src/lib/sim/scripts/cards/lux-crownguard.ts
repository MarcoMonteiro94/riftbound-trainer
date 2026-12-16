import type { CardScript } from "../schema";

/**
 * ":rb_exhaust:: [Reaction] — [Add] :rb_energy_2:. Spend this Energy only to
 * play spells."
 */
export const LUX_CROWNGUARD: CardScript = {
  name: "Lux - Crownguard",
  abilities: [
    {
      id: "addEnergyForSpells",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true },
      effect: { kind: "add", energy: 2, spendOnly: "spells" },
    },
  ],
};
