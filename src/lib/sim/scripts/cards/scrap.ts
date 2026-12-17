import type { CardScript } from "../schema";

/**
 * Scrap token gear: "[Reaction], :rb_exhaust:, Kill this: [Add] :rb_energy_1:." The same ability sits
 * in `TOKEN_DEFINITIONS`, which is what a match runs with.
 */
export const SCRAP: CardScript = {
  name: "Scrap",
  abilities: [
    {
      id: "add",
      kind: "activated",
      keywords: [{ id: "reaction" }],
      cost: { exhaustSelf: true, killSelf: true },
      effect: { kind: "add", energy: 1 },
    },
  ],
};
