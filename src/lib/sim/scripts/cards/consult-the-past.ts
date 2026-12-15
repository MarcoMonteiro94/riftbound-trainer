import type { CardScript } from "../schema";

/** "[Hidden]. [Reaction]. Draw 2." */
export const CONSULT_THE_PAST: CardScript = {
  name: "Consult the Past",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: { kind: "draw", amount: 2 },
};
