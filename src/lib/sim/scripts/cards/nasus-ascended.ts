import type { CardScript } from "../schema";

/**
 * "[Deflect 2]. [Empower] [8]. [Empowered][>] When I conquer, you score 1 point."
 */
export const NASUS_ASCENDED: CardScript = {
  name: "Nasus - Ascended",
  abilities: [],
  keywords: [
    { id: "deflect", value: 2 },
    { id: "empower", value: { energy: 8 } },
    {
      id: "empowered",
      ability: {
        id: "empoweredConquerScore",
        kind: "triggered",
        trigger: { event: "scored", method: "conquer", filter: { self: true } },
        effect: { kind: "gainPoint", amount: 1 },
      },
    },
  ],
};
