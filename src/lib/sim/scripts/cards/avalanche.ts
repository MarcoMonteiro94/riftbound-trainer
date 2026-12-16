import type { CardScript } from "../schema";

/** "Deal 3 to all units in bases." */
export const AVALANCHE: CardScript = {
  name: "Avalanche",
  abilities: [],
  effect: { kind: "deal", target: { type: "unit", location: "base" }, amount: 3 },
};
