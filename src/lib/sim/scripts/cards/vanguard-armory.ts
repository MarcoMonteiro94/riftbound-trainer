import type { CardScript } from "../schema";

/**
 * "[E]: Play three 1 Might Recruit unit tokens. (You may play them to
 * different locations.)": each token chooses its Location (420.2).
 */
export const VANGUARD_ARMORY: CardScript = {
  name: "Vanguard Armory",
  abilities: [
    {
      id: "exhaustRecruit",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: { kind: "playToken", token: "Recruit", count: 3, location: "chosen" },
    },
  ],
};
