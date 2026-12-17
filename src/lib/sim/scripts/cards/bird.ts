import type { CardScript } from "../schema";

/**
 * Bird token (Unleashed print): 1 Might, "[Deflect]". The Deflect lives in `TOKEN_DEFINITIONS`, which
 * is what a match runs with; the script is empty so the keyword is not merged twice.
 */
export const BIRD: CardScript = {
  name: "Bird",
  abilities: [],
};
