import type { CardScript } from "../schema";

/**
 * "Play four 1 Might Recruit unit tokens. (They can be played to your base or to battlefields
 * you control.)": the player picks the Location of each token (420.2).
 */
export const RECRUIT_THE_VANGUARD: CardScript = {
  name: "Recruit the Vanguard",
  abilities: [],
  effect: { kind: "playToken", token: "Recruit", count: 4, location: "chosen" },
};
