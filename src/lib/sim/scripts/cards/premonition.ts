import type { CardScript } from "../schema";

/** "[Reaction]. Draw 3." ([Reaction] comes from the printed card.) */
export const PREMONITION: CardScript = {
  name: "Premonition",
  abilities: [],
  effect: { kind: "draw", amount: 3 },
};
