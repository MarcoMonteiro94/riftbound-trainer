import type { CardScript } from "../schema";

/**
 * "[Deflect]": opponents pay 1 Power of any domain more to choose it with a spell or ability
 * (809.1.c). The tax is the engine's (`deflectCosts`); the script only carries the keyword.
 */
export const POUTY_PORO: CardScript = {
  name: "Pouty Poro",
  abilities: [],
  keywords: [{ id: "deflect" }],
};
