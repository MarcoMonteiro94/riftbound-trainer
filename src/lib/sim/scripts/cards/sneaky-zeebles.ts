import type { CardScript } from "../schema";

/** "When I conquer, [Add] [rainbow]." */
export const SNEAKY_ZEEBLES: CardScript = {
  name: "Sneaky Zeebles",
  abilities: [
    {
      id: "onConquerAddRainbow",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: { kind: "add", power: ["A"] },
    },
  ],
};
